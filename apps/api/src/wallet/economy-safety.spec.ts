import { WalletService } from './wallet.service';
import { readTopUpSnapshot } from './topup-snapshot';
import { CONFIG_REGISTRY } from '@testwise/shared';
import { Account } from '../payments/ledger.service';

const terms = { version: 1, coins: 100, bonusCoins: 20, coinValuePaise: 10, title: 'Original offer' };
function setup() {
  const ledger = { post: jest.fn() };
  const notifications = { event: jest.fn() };
  const config = { get: jest.fn(async (key: string) => key === 'referral.settings' ? { enabled: true, minWithdrawalForCommissionPaise: 0, tierAPercent: 3, tierBPercent: 2, tierCPercent: 1 } : { enabled: true, automaticCoinGrantsEnabled: true, coinValuePaise: 10 }) };
  const service = new WalletService({} as never, config as never, {} as never, ledger as never, notifications as never);
  return { service, ledger, notifications, config };
}
it('enables default referrals safely while keeping direct coin giveaways opt-in and blocking paused grants', async () => {
  const { service, config } = setup();
  const defaults = CONFIG_REGISTRY['wallet.settings'].default;
  expect(defaults).toMatchObject({ automaticCoinGrantsEnabled: true, newcomerBonusCoins: 0, duelWinCoins: 0 });
  expect(CONFIG_REGISTRY['referral.settings'].default).toMatchObject({ enabled: true, tierAPercent: 3, tierBPercent: 2, tierCPercent: 1, signupBonusCoins: 50, referrerSignupBonusCoins: 25 });
  expect(CONFIG_REGISTRY['gamification.coins'].default).toMatchObject({ enabled: false, dailyRewards: Array(7).fill(0), dailyEarnCap: 0 });
  const legacySettings = { ...defaults, automaticCoinGrantsEnabled: false, newcomerBonusCoins: 50 };
  config.get.mockResolvedValueOnce(legacySettings);
  const earn = jest.spyOn(service, 'earn');
  expect(await service.grantAutomatic({} as never, 'student', 50, 'GAME_REWARD', { memo: 'Welcome' })).toBeNull();
  expect(earn).not.toHaveBeenCalled();
});

it.each([
  ['purchased', [{ purchasedDelta: -20, earnedDelta: 0 }, { purchasedDelta: -20, earnedDelta: 0 }], 30, 0],
  ['mixed', [{ purchasedDelta: -15, earnedDelta: -5 }, { purchasedDelta: 0, earnedDelta: -20 }], 15, 15],
  ['earned', [{ purchasedDelta: 0, earnedDelta: -20 }, { purchasedDelta: 0, earnedDelta: -20 }], 0, 30],
  ['purchased against a bot', [{ purchasedDelta: -20, earnedDelta: 0 }], 20, 10],
] as const)('settles %s prizes without reclassifying purchased stakes', async (_case, entries, purchased, earned) => {
  const { service, ledger } = setup();
  const move = jest.spyOn(service, 'move').mockResolvedValue({ replayed: false } as never);
  const tx = { walletTxn: { findMany: jest.fn().mockResolvedValue(entries) } };
  await service.payDuelPrize(tx as never, 'a', 'room', 2, 30, 20, entries.length === 2 ? ['a', 'b'] : ['a']);
  expect(move).toHaveBeenCalledWith(tx, 'a', 'DUEL_PRIZE', { purchased, earned }, expect.objectContaining({ idempotencyKey: 'duel:prize:room:2' }));
  expect(ledger.post).toHaveBeenCalledWith([
    { account: Account.DUEL_ESCROW, debit: 400 },
    { account: Account.COIN_LIABILITY_PURCHASED, credit: purchased * 10 },
    { account: Account.COIN_LIABILITY_EARNED, credit: earned * 10 },
    { account: Account.PLATFORM_REVENUE, credit: 100 },
  ], expect.anything(), tx);
});

it('uses both available buckets for an entry and returns the original split on a refund', async () => {
  const { service } = setup();
  const move = jest.spyOn(service, 'move').mockResolvedValue({ replayed: false, purchasedAfter: 0, earnedAfter: 0 } as never);
  const findUnique = jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ purchasedDelta: -15, earnedDelta: -5 });
  const tx = { wallet: { upsert: jest.fn().mockResolvedValue({ purchased: 15, earned: 5 }) }, walletTxn: { findUnique } };
  await service.holdDuelEntry(tx as never, 'student', 'room', 1, 20, 'ANY');
  await service.refundDuelEntry(tx as never, 'student', 'room', 1);
  expect(move).toHaveBeenNthCalledWith(1, tx, 'student', 'DUEL_ENTRY', { purchased: -15, earned: -5 }, expect.anything());
  expect(move).toHaveBeenNthCalledWith(2, tx, 'student', 'DUEL_REFUND', { purchased: 15, earned: 5 }, expect.anything());
});
it('fulfills the saved top-up offer without re-reading a changed pack', async () => {
  const { service, ledger } = setup();
  const move = jest.spyOn(service, 'move').mockResolvedValue({ replayed: false } as never);
  const tx = { coinPack: { findUniqueOrThrow: jest.fn() } };
  await service.fulfilTopUp(tx as never, { id: 'o', userId: 'u', refId: 'pack', amountPaise: 1000, receiptNo: 'r', purchaseSnapshot: terms });
  expect(move).toHaveBeenCalledWith(tx, 'u', 'TOPUP', { purchased: 120 }, expect.anything());
  expect(tx.coinPack.findUniqueOrThrow).not.toHaveBeenCalled();
  expect(ledger.post).toHaveBeenCalledTimes(1);
});
it('does not post another refund ledger entry on a replay', async () => {
  const { service, ledger } = setup();
  jest.spyOn(service, 'move').mockResolvedValue({ replayed: true } as never);
  const tx = { walletTxn: { findUnique: async () => ({ purchasedDelta: 120 }) } };
  await service.reverseTopUp(tx as never, { id: 'o', userId: 'u', amountPaise: 1000, receiptNo: 'r', purchaseSnapshot: terms });
  expect(ledger.post).not.toHaveBeenCalled();
});
it('rejects corrupt snapshots instead of falling back to a different current offer', () => {
  expect(() => readTopUpSnapshot({ ...terms, coins: -1 })).toThrow('Invalid saved');
  expect(readTopUpSnapshot(null)).toBeNull();
});
it('never pays the withdrawing user through a circular referral graph', async () => {
  const { service } = setup();
  const earn = jest.spyOn(service, 'earn').mockResolvedValue({ replayed: false } as never);
  const tx = { user: { findUnique: async () => ({ id: 'u', referredBy: { id: 'u', referredBy: null } }) }, referralCommission: { create: jest.fn() } };
  await service.distributeReferralCommissions('u', 10000, 'redemption', tx as never);
  expect(earn).not.toHaveBeenCalled();
});
it('does not round sub-coin commissions up into extra money', async () => {
  const { service } = setup();
  const earn = jest.spyOn(service, 'earn').mockResolvedValue({ replayed: false } as never);
  const tx = { user: { findUnique: async () => ({ id: 'u', referredBy: { id: 'parent', referredBy: null } }) }, referralCommission: { create: jest.fn() } };
  await service.distributeReferralCommissions('u', 10, 'redemption', tx as never);
  expect(earn).not.toHaveBeenCalled();
});
it('does not duplicate commission records or notifications after an earning replay', async () => {
  const { service, notifications } = setup();
  jest.spyOn(service, 'earn').mockResolvedValue({ replayed: true } as never);
  const tx = { user: { findUnique: async () => ({ id: 'u', referredBy: { id: 'parent', referredBy: null } }) }, referralCommission: { create: jest.fn() } };
  await service.distributeReferralCommissions('u', 10000, 'redemption', tx as never);
  expect(tx.referralCommission.create).not.toHaveBeenCalled();
  expect(notifications.event).not.toHaveBeenCalled();
});
it('does not issue withdrawal commissions for voucher fulfillment', async () => {
  const { service } = setup();
  const redemption = { id: 'r', userId: 'u', status: 'APPROVED', reward: { kind: 'VOUCHER', titleEn: 'Voucher' }, voucherCode: 'TEST', coins: 100, fromPurchased: 0, fromEarned: 100, costPaise: 1000 };
  const tx = { redemption: { updateMany: async () => ({ count: 1 }) } };
  (service as any).prisma = { redemption: { findUnique: async () => redemption }, $transaction: async (fn: (tx: unknown) => unknown) => fn(tx) };
  (service as any).audit = { log: jest.fn() };
  jest.spyOn(service, 'move').mockResolvedValue({ replayed: false } as never);
  jest.spyOn(service, 'adminDto').mockResolvedValue({} as never);
  const commissions = jest.spyOn(service, 'distributeReferralCommissions').mockResolvedValue();
  await service.act('r', { action: 'FULFILL' }, { type: 'ADMIN', id: 'admin' });
  expect(commissions).not.toHaveBeenCalled();
});
