import { BadRequestException, ConflictException } from '@nestjs/common';
import { CONFIG_REGISTRY } from '@testwise/shared';
import { AppConfigService } from './app-config.service';

function setup() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    appConfig: {
      findUnique: jest.fn().mockResolvedValue({ version: 2, value: {} }),
      upsert: jest.fn().mockResolvedValue({ version: 3 }),
    },
    configChange: { create: jest.fn() },
  };
  const prisma = { $transaction: jest.fn(async (fn) => fn(tx)) };
  const service = new AppConfigService(prisma as never, { log: jest.fn() } as never, { del: jest.fn() } as never);
  const save = (version?: number) => service.update('exam.integrity', CONFIG_REGISTRY['exam.integrity'].default, { type: 'ADMIN', id: 'admin' }, version);
  return { service, tx, save };
}

describe('configuration concurrency', () => {
  it('rejects stale editors without writing history or values', async () => {
    const { tx, save } = setup();
    await expect(save(1)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.appConfig.upsert).not.toHaveBeenCalled();
    expect(tx.configChange.create).not.toHaveBeenCalled();
  });
  it('accepts the current version and records a new version', async () => {
    const { tx, save } = setup();
    await expect(save(2)).resolves.toEqual({ version: 3 });
    expect(tx.configChange.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ version: 3 }) }));
  });
  it('rejects malformed preconditions and prototype keys', async () => {
    const { service, save } = setup();
    await expect(save(-1)).rejects.toBeInstanceOf(BadRequestException);
    expect(service.isKey('constructor')).toBe(false);
    expect(service.isKey('__proto__')).toBe(false);
  });
});

it('admin values and versions come from the same database snapshot', async () => {
  const value = { ...CONFIG_REGISTRY['exam.integrity'].default, gracePeriodSeconds: 7 };
  const prisma = { appConfig: { findMany: async () => [{ key: 'exam.integrity', value, version: 4, updatedAt: new Date() }] } };
  const service = new AppConfigService(prisma as never, {} as never, {} as never);
  const cachedRead = jest.spyOn(service, 'get').mockRejectedValue(new Error('Do not pair cached values with new database versions'));
  const entries = await service.listForAdmin();
  expect(entries.find((e) => e.key === 'exam.integrity')).toMatchObject({ version: 4, value: { gracePeriodSeconds: 7 } });
  expect(cachedRead).not.toHaveBeenCalled();
});

it('preview validates without saving and applies registered business rules', () => {
  const { service, tx } = setup();
  expect(service.preview('exam.integrity', CONFIG_REGISTRY['exam.integrity'].default)).toHaveProperty('value');
  expect(tx.appConfig.upsert).not.toHaveBeenCalled();
  service.registerValidator('exam.integrity', () => 'This configuration is unavailable');
  expect(() => service.preview('exam.integrity', CONFIG_REGISTRY['exam.integrity'].default)).toThrow(BadRequestException);
});

it('restoring history uses current validation and an optimistic version precondition', async () => {
  const value = CONFIG_REGISTRY['exam.integrity'].default;
  const prisma = { configChange: { findFirst: jest.fn().mockResolvedValue({ newValue: value }) } };
  const service = new AppConfigService(prisma as never, {} as never, {} as never);
  const update = jest.spyOn(service, 'update').mockResolvedValue({ version: 6 } as never);
  const actor = { type: 'ADMIN' as const, id: 'admin' };
  await expect(service.restore('exam.integrity', 2, 5, actor)).resolves.toEqual({ version: 6 });
  expect(prisma.configChange.findFirst).toHaveBeenCalledWith({ where: { key: 'exam.integrity', version: 2 } });
  expect(update).toHaveBeenCalledWith('exam.integrity', value, actor, 5, 2);
  await expect(service.restore('exam.integrity', 2, undefined as never, actor)).rejects.toBeInstanceOf(BadRequestException);
});
