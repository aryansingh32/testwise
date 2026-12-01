import { assertNoReferralCycle } from './referral-graph';
it('rejects linking into a cycle detected in the database ancestry', async () => {
  await expect(assertNoReferralCycle({ $queryRaw: async () => [{ unsafe: true }] } as never, 'u', 'parent')).rejects.toThrow('circular');
});
it('accepts an acyclic ancestry', async () => {
  await expect(assertNoReferralCycle({ $queryRaw: async () => [{ unsafe: false }] } as never, 'u', 'parent')).resolves.toBeUndefined();
});
