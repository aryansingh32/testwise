export type PetCoinShortfallIntent = {
  type: 'coin_shortfall';
  kind: 'series' | 'tournament' | 'duel' | 'reward';
  slugOrId: string;
  titleEn: string;
  titleHi?: string | null;
  verifiedPriceCoins: number;
  availableCoins: number;
  earnedOnly?: boolean;
  returnTo: string;
  timestamp: number;
};

export type PetPaymentFailureIntent = {
  type: 'payment_failed';
  orderId?: string;
  message: string;
  returnTo?: string;
  timestamp: number;
};

export type PetPaymentSuccessIntent = {
  type: 'payment_succeeded';
  orderId: string;
  coinsAdded: number;
  timestamp: number;
};

export type PetIntentEvent =
  | PetCoinShortfallIntent
  | PetPaymentFailureIntent
  | PetPaymentSuccessIntent;

type Listener = (ev: PetIntentEvent) => void;

const listeners = new Set<Listener>();
let latestIntent: PetIntentEvent | null = null;

/** Publishes a genuine user-initiated commerce or payment event (never background speculation). */
export function emitPetIntent(ev: PetIntentEvent) {
  latestIntent = ev;
  for (const cb of listeners) {
    try {
      cb(ev);
    } catch {
      // Listener errors must never disrupt commerce flows.
    }
  }
}

export function getLatestPetIntent(maxAgeMs = 120_000, now = Date.now()): PetIntentEvent | null {
  if (!latestIntent) return null;
  if (now - latestIntent.timestamp > maxAgeMs) return null;
  return latestIntent;
}

export function clearPetIntent() {
  latestIntent = null;
}

export function subscribePetIntent(cb: Listener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
