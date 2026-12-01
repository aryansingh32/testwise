import { ConflictException } from '@nestjs/common';

export interface TopUpSnapshot { version: 1; coins: number; bonusCoins: number; coinValuePaise: number; title: string }
export function readTopUpSnapshot(value: unknown): TopUpSnapshot | null {
  if (value == null) return null; // Legacy orders predate the snapshot migration.
  const s = value as TopUpSnapshot;
  if (s.version !== 1 || !Number.isSafeInteger(s.coins) || s.coins <= 0 || !Number.isSafeInteger(s.bonusCoins) || s.bonusCoins < 0 || !Number.isSafeInteger(s.coinValuePaise) || s.coinValuePaise <= 0 || typeof s.title !== 'string') {
    throw new ConflictException('Invalid saved top-up terms. Contact support with the order reference.');
  }
  return s;
}
