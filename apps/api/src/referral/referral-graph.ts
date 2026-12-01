import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export async function lockReferralGraph(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('testwise:referral-links', 0))`;
}
export async function assertNoReferralCycle(tx: Prisma.TransactionClient, userId: string, referrerId: string) {
  const rows = await tx.$queryRaw<{ unsafe: boolean }[]>`
    WITH RECURSIVE ancestry AS (
      SELECT id, "referredById", ARRAY[id] AS path FROM "User" WHERE id = ${referrerId}
      UNION ALL
      SELECT u.id, u."referredById", a.path || u.id FROM "User" u JOIN ancestry a ON u.id = a."referredById"
      WHERE NOT u.id = ANY(a.path)
    ) SELECT EXISTS(SELECT 1 FROM ancestry WHERE id = ${userId} OR "referredById" = ANY(path)) AS unsafe`;
  if (rows[0]?.unsafe) throw new BadRequestException('This referral would create a circular referral chain');
}
