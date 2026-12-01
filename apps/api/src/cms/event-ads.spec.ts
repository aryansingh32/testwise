import { bannerSchema } from '@testwise/shared';
import { AdminCmsController, HomeController } from './cms.controller';

const actor = { id: 'admin', type: 'ADMIN' } as const;
const startsAt = '2026-12-01T10:00:00Z';
const endsAt = '2026-12-01T12:00:00Z';

describe('event ad scheduling', () => {
  const create = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'event', ...data }));
  const update = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'event', ...data }));
  const findUnique = jest.fn(async () => ({ id: 'event', placement: 'EVENT_AD', active: false }));
  const controller = new AdminCmsController(
    { banner: { create, update, findUnique } } as never,
    { log: jest.fn() } as never,
    null as never,
  );
  const ad = (fields: Record<string, unknown> = {}) => bannerSchema.parse({ titleEn: 'Winter Olympiad', placement: 'EVENT_AD', ...fields });

  beforeEach(() => jest.clearAllMocks());

  it('creates hidden event ads while ordinary banners keep their legacy default', async () => {
    await controller.createBanner(ad(), actor);
    expect(create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ placement: 'EVENT_AD', active: false }) });
    await controller.createBanner(bannerSchema.parse({ titleEn: 'Regular banner' }), actor);
    expect(create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ placement: 'HOME_CAROUSEL', active: true }) });
  });

  it('requires a valid window and an HTTPS destination if supplied', async () => {
    await expect(controller.createBanner(ad({ active: true }), actor)).rejects.toThrow('start and end time');
    await expect(controller.createBanner(ad({ active: true, startsAt: endsAt, endsAt: startsAt }), actor)).rejects.toThrow('end after it starts');
    await expect(controller.createBanner(ad({ active: true, startsAt, endsAt, linkType: 'URL', linkTarget: 'http://events.example.org' }), actor)).rejects.toThrow('HTTPS');
    expect(create).not.toHaveBeenCalled();
    await controller.createBanner(ad({ active: true, startsAt, endsAt, linkType: 'URL', linkTarget: 'https://events.example.org/olympiad' }), actor);
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ startsAt: new Date(startsAt), endsAt: new Date(endsAt), active: true }) });
  });

  it('keeps an existing event ad hidden and in its placement on an update without those fields', async () => {
    await controller.updateBanner('event', bannerSchema.parse({ titleEn: 'Updated title' }), actor);
    expect(update).toHaveBeenCalledWith({ where: { id: 'event' }, data: expect.objectContaining({ placement: 'EVENT_AD', active: false }) });
  });

  it('keeps event ads out of the carousel and excludes expired ads even from a warm feed cache', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-01T11:59:59Z') });
    try {
      const findMany = jest.fn(async () => [
        { id: 'regular', placement: 'HOME_CAROUSEL', titleEn: 'Practice' },
        { id: 'event', placement: 'EVENT_AD', titleEn: 'Winter Olympiad', startsAt: new Date(startsAt), endsAt: new Date(endsAt) },
      ]);
      const empty = async () => [];
      const prisma = {
        banner: { findMany }, homeSection: { findMany: empty }, exam: { findMany: empty }, userExam: { findMany: empty },
        attempt: { findMany: empty, count: async () => 0 }, enrollment: { findMany: empty },
        attemptAnswer: { count: async () => 0 }, user: { findUniqueOrThrow: async () => ({ xp: 0 }) },
      };
      const home = new HomeController(
        prisma as never, null as never, { get: async () => ({}) } as never, { forUser: empty } as never,
        { unreadCount: async () => 0 } as never, null as never,
      );
      const user = { id: 'learner' } as never;
      await expect(home.home(user)).resolves.toMatchObject({
        banners: [{ id: 'regular' }], eventAds: [{ id: 'event', activeForMs: 1_000 }],
      });
      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ active: true }) }));
      jest.setSystemTime(new Date(endsAt));
      await expect(home.home(user)).resolves.toMatchObject({ banners: [{ id: 'regular' }], eventAds: [] });
      expect(findMany).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
