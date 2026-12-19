import { ConflictException } from '@nestjs/common';
import { PaidDuelsService } from './paid-duels.service';
import { StakeDuelCategoriesService } from './stake-duel-categories.service';

describe('Stake Duel Categories, Idempotency & Booking Reconciliation', () => {
  it('computes 4v4 headline team prize without misrepresenting individual payout and falls back cleanly when 4v4 is absent', async () => {
    const now = new Date('2026-12-19T12:00:00Z');
    jest.useFakeTimers().setSystemTime(now);
    try {
      const future = new Date(now.getTime() + 60 * 60_000);
      const regFuture = new Date(now.getTime() + 20 * 60_000);
      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            status: 'ACTIVE',
            audience: 'EXAM',
            classLevel: null,
            dateOfBirth: new Date('2000-01-01'),
            guardianConsent: true,
          }),
          findMany: jest.fn().mockResolvedValue([{ id: 'u1', displayName: 'Aarav', avatarUrl: null, duelRating: 1250 }]),
        },
        userExam: { findMany: jest.fn().mockResolvedValue([]) },
        duelCategory: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'cat-maths',
              slug: 'maths-basics',
              titleEn: 'Maths Basics',
              titleHi: 'गणित मूल बातें',
              descriptionEn: 'Arithmetic & algebra sprints',
              descriptionHi: null,
              icon: 'calculator',
              imageUrl: null,
              accentColor: '#F59E0B',
              sortOrder: 1,
              visible: true,
              featured: true,
              examId: null,
              subjectId: null,
              chapterId: null,
              topicId: null,
              questionCount: 10,
              secondsPerQuestion: 20,
              matchDurationSec: 200,
              rulesEn: null,
              rulesHi: null,
              scoringRulesEn: null,
              scoringRulesHi: null,
              tiePolicyEn: null,
              tiePolicyHi: null,
              cancellationPolicyEn: null,
              cancellationPolicyHi: null,
              joiningRestrictionsEn: null,
              joiningRestrictionsHi: null,
              minParticipationNoteEn: null,
              minParticipationNoteHi: null,
              platformFeePercent: 10,
              eligibility: {},
              exam: null,
              subject: null,
              chapter: null,
              topic: null,
              offers: [
                {
                  id: 'off-1v1',
                  categoryId: 'cat-maths',
                  titleEn: 'Maths 1v1',
                  titleHi: null,
                  status: 'LIVE',
                  teamSize: 1,
                  entryCoins: 50,
                  prizeCoins: 90,
                  questionCount: 10,
                  secondsPerQuestion: 20,
                  regOpensAt: null,
                  startsAt: future,
                  registrationCutoffMinutes: 2,
                  teamRules: {},
                  eligibility: {},
                  exam: null,
                  subject: null,
                  rooms: [
                    {
                      id: 'rm-1',
                      offerId: 'off-1v1',
                      seq: 1,
                      title: 'Morning Table 1',
                      status: 'OPEN',
                      teamSize: 1,
                      entryCoins: 50,
                      prizeCoins: 90,
                      playerAId: null,
                      playerBId: null,
                      botPersonaId: null,
                      duelId: null,
                      cycle: 0,
                      winnerSide: null,
                      cancelReason: null,
                      cancelledAt: null,
                      startsAt: future,
                      waitingUntil: null,
                      readyBy: null,
                      matchedAt: null,
                      settledAt: null,
                      createdAt: now,
                      updatedAt: now,
                      botPersona: null,
                      seats: [],
                    },
                  ],
                },
                {
                  id: 'off-4v4',
                  categoryId: 'cat-maths',
                  titleEn: 'Maths 4v4 Squad',
                  titleHi: null,
                  status: 'LIVE',
                  teamSize: 4,
                  entryCoins: 50,
                  prizeCoins: 360,
                  questionCount: 10,
                  secondsPerQuestion: 20,
                  regOpensAt: null,
                  startsAt: future,
                  registrationCutoffMinutes: 2,
                  teamRules: {},
                  eligibility: {},
                  exam: null,
                  subject: null,
                  rooms: [
                    {
                      id: 'rm-4',
                      offerId: 'off-4v4',
                      seq: 1,
                      title: 'Squad Room A',
                      status: 'OPEN',
                      teamSize: 4,
                      entryCoins: 50,
                      prizeCoins: 360,
                      playerAId: null,
                      playerBId: null,
                      botPersonaId: null,
                      duelId: null,
                      cycle: 0,
                      winnerSide: null,
                      cancelReason: null,
                      cancelledAt: null,
                      startsAt: future,
                      waitingUntil: null,
                      readyBy: null,
                      matchedAt: null,
                      settledAt: null,
                      createdAt: now,
                      updatedAt: now,
                      botPersona: null,
                      seats: [],
                    },
                  ],
                },
              ],
            },
            {
              id: 'cat-sci',
              slug: 'science-upcoming',
              titleEn: 'Science Rooms',
              titleHi: null,
              descriptionEn: null,
              descriptionHi: null,
              icon: 'flask',
              imageUrl: null,
              accentColor: '#3B82F6',
              sortOrder: 2,
              visible: true,
              featured: false,
              examId: null,
              subjectId: null,
              chapterId: null,
              topicId: null,
              questionCount: 10,
              secondsPerQuestion: 20,
              matchDurationSec: 200,
              rulesEn: null,
              rulesHi: null,
              scoringRulesEn: null,
              scoringRulesHi: null,
              tiePolicyEn: null,
              tiePolicyHi: null,
              cancellationPolicyEn: null,
              cancellationPolicyHi: null,
              joiningRestrictionsEn: null,
              joiningRestrictionsHi: null,
              minParticipationNoteEn: null,
              minParticipationNoteHi: null,
              platformFeePercent: 0,
              eligibility: {},
              exam: null,
              subject: null,
              chapter: null,
              topic: null,
              offers: [
                {
                  id: 'off-2v2',
                  categoryId: 'cat-sci',
                  titleEn: 'Science 2v2',
                  titleHi: null,
                  status: 'LIVE',
                  teamSize: 2,
                  entryCoins: 100,
                  prizeCoins: 360,
                  questionCount: 10,
                  secondsPerQuestion: 20,
                  regOpensAt: regFuture,
                  startsAt: future,
                  registrationCutoffMinutes: 2,
                  teamRules: {},
                  eligibility: {},
                  exam: null,
                  subject: null,
                  rooms: [
                    {
                      id: 'rm-2',
                      offerId: 'off-2v2',
                      seq: 1,
                      title: null,
                      status: 'OPEN',
                      teamSize: 2,
                      entryCoins: 100,
                      prizeCoins: 360,
                      playerAId: null,
                      playerBId: null,
                      botPersonaId: null,
                      duelId: null,
                      cycle: 0,
                      winnerSide: null,
                      cancelReason: null,
                      cancelledAt: null,
                      startsAt: future,
                      waitingUntil: null,
                      readyBy: null,
                      matchedAt: null,
                      settledAt: null,
                      createdAt: now,
                      updatedAt: now,
                      botPersona: null,
                      seats: [],
                    },
                  ],
                },
              ],
            },
          ]),
        },
        duelOffer: { findMany: jest.fn().mockResolvedValue([]) },
      };

      const config = {
        get: jest.fn((key: string) => {
          if (key === 'duels.paid') {
            return Promise.resolve({ enabled: true, entrySource: 'ANY', minorsAllowed: true, waitMinutes: 10, readySeconds: 90, maxActiveRoomsPerUser: 2, maxEntriesPerDay: 20, maxEntryCoinsPerDay: 2000 });
          }
          return Promise.resolve({ adultAge: 18, minorRequiresGuardianConsent: false });
        }),
      };
      const wallet = {
        wallet: jest.fn().mockResolvedValue({ purchased: 200, earned: 500, held: 0, available: 700, withdrawable: 500, frozen: false, frozenReason: null, coinValuePaise: 10 }),
      };
      const svc = new StakeDuelCategoriesService(prisma as never, config as never, wallet as never, {} as never, {} as never);

      const res = await svc.listCategories('u1', {});
      expect(res.categories).toHaveLength(2);
      const maths = res.categories.find((c) => c.id === 'cat-maths')!;
      expect(maths.headlinePrize).toEqual({
        format: '4vs4',
        teamSize: 4,
        minTeamCoins: 360,
        maxTeamCoins: 360,
        perPlayerMinCoins: 90,
        perPlayerMaxCoins: 90,
        isTeamFormat: true,
      });
      expect(maths.availabilityStatus).toBe('AVAILABLE');

      const sci = res.categories.find((c) => c.id === 'cat-sci')!;
      expect(sci.headlinePrize).toEqual({
        format: '2vs2',
        teamSize: 2,
        minTeamCoins: 360,
        maxTeamCoins: 360,
        perPlayerMinCoins: 180,
        perPlayerMaxCoins: 180,
        isTeamFormat: true,
      });
      expect(sci.availabilityStatus).toBe('UPCOMING');
    } finally {
      jest.useRealTimers();
    }
  });

  it('idempotently returns confirmed booking without charging coins twice when identical idempotencyKey is retried', async () => {
    const holdDuelEntry = jest.fn();
    const prisma = {
      user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'u1', status: 'ACTIVE', dateOfBirth: new Date('2000-01-01'), guardianConsent: true }) },
      duelOffer: { findUnique: jest.fn().mockResolvedValue({ id: 'off-1', status: 'LIVE', teamSize: 1, entryCoins: 50, prizeCoins: 90, eligibility: {} }) },
      userExam: { findMany: jest.fn().mockResolvedValue([]) },
      duelBookingAttempt: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'att-1',
          userId: 'u1',
          roomId: 'rm-1',
          idempotencyKey: 'checkout-key-123456',
          status: 'CONFIRMED',
          side: 'A',
          slotNumber: 1,
          duelId: null,
        }),
      },
      duelRoom: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'rm-1',
          offerId: 'off-1',
          seq: 1,
          status: 'WAITING',
          teamSize: 1,
          cycle: 1,
          duelId: null,
          startsAt: null,
          waitingUntil: new Date('2026-12-19T12:15:00Z'),
          seats: [{ cycle: 1, side: 'A', slotNumber: 1, userId: 'u1' }],
        }),
      },
    };
    const config = {
      get: jest.fn((key: string) =>
        Promise.resolve(
          key === 'features.flags'
            ? { duels: true }
            : key === 'duels.paid'
              ? { enabled: true, entrySource: 'ANY', minorsAllowed: true, waitMinutes: 10, readySeconds: 90, maxActiveRoomsPerUser: 2, maxEntriesPerDay: 20, maxEntryCoinsPerDay: 2000 }
              : { adultAge: 18, minorRequiresGuardianConsent: false },
        ),
      ),
    };
    const wallet = {
      settings: jest.fn().mockResolvedValue({ enabled: true, coinValuePaise: 10 }),
      wallet: jest.fn().mockResolvedValue({ available: 450, earned: 450, purchased: 0 }),
      holdDuelEntry,
    };
    const service = new PaidDuelsService(prisma as never, config as never, wallet as never, {} as never, {} as never, {} as never);

    const out = await service.joinRoom('u1', 'rm-1', {
      idempotencyKey: 'checkout-key-123456',
      expectedEntryCoins: 50,
      side: 'A',
      slotNumber: 1,
    });

    expect(out.roomId).toBe('rm-1');
    expect(out.balanceAfter).toBe(450);
    expect(out.side).toBe('A');
    expect(out.slotNumber).toBe(1);
    expect(holdDuelEntry).not.toHaveBeenCalled();
  });

  it('rejects checkout if prize or entry fee changed between review and confirmation', async () => {
    const offer = {
      id: 'off-1',
      status: 'LIVE',
      teamSize: 1,
      entryCoins: 50,
      prizeCoins: 90,
      questionCount: 10,
      secondsPerQuestion: 20,
      eligibility: {},
    };
    const tx = {
      duelOffer: { findUnique: jest.fn().mockResolvedValue(offer) },
      duelRoom: {
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn().mockResolvedValue({
          id: 'rm-1',
          offerId: 'off-1',
          seq: 1,
          status: 'OPEN',
          teamSize: 1,
          entryCoins: 60,
          prizeCoins: 100,
          cycle: 0,
          startsAt: null,
          seats: [],
        }),
      },
      duelRoomSeat: { count: jest.fn().mockResolvedValue(0) },
    };
    const prisma = {
      user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'u1', status: 'ACTIVE', dateOfBirth: new Date('2000-01-01'), guardianConsent: true }) },
      duelOffer: { findUnique: jest.fn().mockResolvedValue(offer) },
      userExam: { findMany: jest.fn().mockResolvedValue([]) },
      duelRoom: { findUnique: jest.fn().mockResolvedValue({ id: 'rm-1', offerId: 'off-1' }) },
      $transaction: jest.fn((fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    };
    const config = {
      get: jest.fn((key: string) =>
        Promise.resolve(
          key === 'features.flags'
            ? { duels: true }
            : key === 'duels.paid'
              ? { enabled: true, entrySource: 'ANY', minorsAllowed: true, waitMinutes: 10, readySeconds: 90, maxActiveRoomsPerUser: 2, maxEntriesPerDay: 20, maxEntryCoinsPerDay: 2000 }
              : { adultAge: 18, minorRequiresGuardianConsent: false },
        ),
      ),
    };
    const wallet = {
      settings: jest.fn().mockResolvedValue({ enabled: true, coinValuePaise: 10 }),
      duelEntriesToday: jest.fn().mockResolvedValue({ count: 0, coins: 0 }),
      holdDuelEntry: jest.fn(),
    };
    const service = new PaidDuelsService(prisma as never, config as never, wallet as never, {} as never, {} as never, {} as never);

    await expect(
      service.joinRoom('u1', 'rm-1', {
        expectedEntryCoins: 50,
        expectedPrizeCoins: 90,
      }),
    ).rejects.toThrow(ConflictException);
    expect(wallet.holdDuelEntry).not.toHaveBeenCalled();
  });

  it('reconciles booking attempts and computes REFUNDED vs REFUND_PENDING from ledger txns', async () => {
    const prisma = {
      duelBookingAttempt: {
        findUnique: jest.fn().mockResolvedValue({
          userId: 'u1',
          roomId: 'rm-c',
          idempotencyKey: 'timeout-key-999',
          status: 'CONFIRMED',
          seatId: 'seat-1',
          duelId: null,
        }),
      },
      duelRoomSeat: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'seat-1',
            roomId: 'rm-c',
            cycle: 1,
            side: 'A',
            slotNumber: 1,
            joinedAt: new Date('2026-12-19T10:00:00Z'),
            room: {
              id: 'rm-c',
              offerId: 'off-1',
              seq: 2,
              title: 'Evening 2',
              status: 'CANCELLED',
              teamSize: 2,
              entryCoins: 50,
              prizeCoins: 180,
              cycle: 1,
              winnerSide: null,
              cancelReason: 'Not enough players',
              startsAt: new Date('2026-12-19T18:00:00Z'),
              readyBy: null,
              settledAt: new Date('2026-12-19T18:00:00Z'),
              duelId: null,
              seats: [{ cycle: 1, side: 'A', slotNumber: 1, userId: 'u1' }],
              offer: {
                id: 'off-1',
                titleEn: 'Physics 2v2',
                titleHi: null,
                registrationCutoffMinutes: 2,
                category: { id: 'cat-phy', titleEn: 'Physics Rooms', titleHi: null },
              },
            },
          },
        ]),
      },
      walletTxn: {
        findMany: jest.fn().mockResolvedValue([{ idempotencyKey: 'duel:refund:rm-c:1:u1' }]),
      },
    };
    const svc = new StakeDuelCategoriesService(prisma as never, {} as never, {} as never, {} as never, {} as never);

    const rec = await svc.reconcileBooking('u1', 'timeout-key-999');
    expect(rec.status).toBe('CONFIRMED');
    expect(rec.booking?.refundStatus).toBe('REFUNDED');
    expect(rec.booking?.lifecycleState).toBe('REFUNDED');
    expect(rec.booking?.categoryId).toBe('cat-phy');
  });
});
