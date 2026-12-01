import type { PetContextDto } from '@testwise/shared';

export type PetPersona = 'newcomer' | 'competitor' | 'scholar' | 'earner' | 'ready_to_topup';

export interface PetBehaviorProfile {
  sessions: number;
  coinStage: 0 | 1 | 2 | 3;
  routeVisits: Record<string, number>;
  anchorClicks: Record<string, number>;
  topupVisits: number;
  arenaVisits: number;
  arenaActions: number;
  dismissedCategories: Record<string, number>;
  dismissalCounts: Record<string, number>;
  clickedAdIds: string[];
  recentTrail: string[];
  persona: PetPersona;
  updatedAt: number;
}

export function createInitialBehaviorProfile(now = Date.now()): PetBehaviorProfile {
  return {
    sessions: 1,
    coinStage: 0,
    routeVisits: {},
    anchorClicks: {},
    topupVisits: 0,
    arenaVisits: 0,
    arenaActions: 0,
    dismissedCategories: {},
    dismissalCounts: {},
    clickedAdIds: [],
    recentTrail: [],
    persona: 'newcomer',
    updatedAt: now,
  };
}

export function normalizeBehaviorProfile(raw: unknown): PetBehaviorProfile {
  const base = createInitialBehaviorProfile();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<PetBehaviorProfile>;
  return {
    sessions: typeof r.sessions === 'number' && r.sessions >= 1 ? r.sessions : 1,
    coinStage: r.coinStage === 1 || r.coinStage === 2 || r.coinStage === 3 ? r.coinStage : 0,
    routeVisits: r.routeVisits && typeof r.routeVisits === 'object' ? r.routeVisits : {},
    anchorClicks: r.anchorClicks && typeof r.anchorClicks === 'object' ? r.anchorClicks : {},
    topupVisits: typeof r.topupVisits === 'number' ? r.topupVisits : 0,
    arenaVisits: typeof r.arenaVisits === 'number' ? r.arenaVisits : 0,
    arenaActions: typeof r.arenaActions === 'number' ? r.arenaActions : 0,
    dismissedCategories: r.dismissedCategories && typeof r.dismissedCategories === 'object' ? r.dismissedCategories : {},
    dismissalCounts: r.dismissalCounts && typeof r.dismissalCounts === 'object' ? r.dismissalCounts : {},
    clickedAdIds: Array.isArray(r.clickedAdIds) ? r.clickedAdIds.slice(-30) : [],
    recentTrail: Array.isArray(r.recentTrail) ? r.recentTrail.slice(-12) : [],
    persona:
      r.persona === 'competitor' ||
      r.persona === 'scholar' ||
      r.persona === 'earner' ||
      r.persona === 'ready_to_topup'
        ? r.persona
        : 'newcomer',
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : base.updatedAt,
  };
}

export function classifyPersona(profile: PetBehaviorProfile, ctx: PetContextDto | null): PetPersona {
  const clicks = profile.anchorClicks;
  const routes = profile.routeVisits;

  const coinSignals =
    (clicks['home.coins'] ?? 0) +
    (clicks['home.referral'] ?? 0) +
    (clicks['wallet.balance'] ?? 0) +
    (clicks['wallet.actions'] ?? 0) +
    (clicks['wallet.referral'] ?? 0) +
    (routes['/wallet'] ?? 0) +
    (routes['/wallet/referral'] ?? 0) +
    (routes['/wallet/rewards'] ?? 0);

  const arenaSignals =
    profile.arenaVisits +
    profile.arenaActions +
    (clicks['home.battle'] ?? 0) +
    (clicks['home.contest'] ?? 0) +
    (clicks['nav.arena'] ?? 0) +
    (clicks['arena.tabs'] ?? 0) +
    (clicks['duel.find'] ?? 0) +
    (clicks['coin.offers'] ?? 0);

  const studySignals =
    (clicks['home.practice'] ?? 0) +
    (clicks['home.mistakes'] ?? 0) +
    (clicks['nav.store'] ?? 0) +
    (routes['/store'] ?? 0) +
    (routes['/analysis'] ?? 0) +
    (routes['/mistakes'] ?? 0);

  const cheapestEntry = ctx?.competitions.featuredContests.find((c) => c.entryMode === 'PAID' && !c.registered)?.entryCoins
    ?? ctx?.duels.cheapestPaidOffer?.entryCoins
    ?? 0;

  if (
    ctx?.wallet.topUpEnabled &&
    ((profile.topupVisits > 0 && ctx.wallet.availableCoins < Math.max(50, cheapestEntry)) ||
      (arenaSignals >= 3 && cheapestEntry > 0 && ctx.wallet.availableCoins < cheapestEntry))
  ) {
    return 'ready_to_topup';
  }

  if ((ctx?.learning.testsCompleted ?? 0) === 0 && arenaSignals < 2 && studySignals < 2 && profile.sessions <= 2) {
    return 'newcomer';
  }

  if (arenaSignals >= studySignals && arenaSignals >= coinSignals && arenaSignals >= 2) {
    return 'competitor';
  }

  if (coinSignals > studySignals && coinSignals >= 2) {
    return 'earner';
  }

  if (studySignals >= 2) {
    return 'scholar';
  }

  return 'newcomer';
}

export function recordRouteVisit(profile: PetBehaviorProfile, path: string, ctx: PetContextDto | null, now = Date.now()): PetBehaviorProfile {
  const key = path.replace(/\/[^/]+$/, (seg, idx, full) => {
    if (full.startsWith('/tournament/') || full.startsWith('/series/') || full.startsWith('/result/') || full.startsWith('/orders/') || full.startsWith('/support/')) {
      return idx > 1 ? '/:id' : seg;
    }
    return seg;
  });

  const routeVisits = { ...profile.routeVisits, [key]: (profile.routeVisits[key] ?? 0) + 1 };
  const isArena = key === '/arena' || key.startsWith('/tournament/') || key.startsWith('/duels');
  const next: PetBehaviorProfile = {
    ...profile,
    routeVisits,
    topupVisits: profile.topupVisits + (path.startsWith('/wallet/topup') ? 1 : 0),
    arenaVisits: profile.arenaVisits + (isArena ? 1 : 0),
    recentTrail: [...profile.recentTrail.filter((x) => x !== key), key].slice(-12),
    updatedAt: now,
  };
  next.persona = classifyPersona(next, ctx);
  return next;
}

export function recordAnchorInteraction(profile: PetBehaviorProfile, anchorId: string, ctx: PetContextDto | null, now = Date.now()): PetBehaviorProfile {
  const anchorClicks = { ...profile.anchorClicks, [anchorId]: (profile.anchorClicks[anchorId] ?? 0) + 1 };
  const isArenaAction =
    anchorId.startsWith('duel.') ||
    anchorId.startsWith('coin.') ||
    anchorId === 'contest.action' ||
    anchorId === 'arena.list';

  let coinStage = profile.coinStage;
  if (anchorId === 'home.coins' && coinStage < 1) coinStage = 1;
  if ((anchorId === 'home.referral' || anchorId === 'wallet.referral' || anchorId === 'referral.overview') && coinStage < 2) coinStage = 2;
  if ((anchorId === 'wallet.actions' || anchorId === 'coin.offers' || anchorId === 'contest.action') && coinStage < 3) coinStage = 3;

  const next: PetBehaviorProfile = {
    ...profile,
    coinStage,
    anchorClicks,
    arenaActions: profile.arenaActions + (isArenaAction ? 1 : 0),
    updatedAt: now,
  };
  next.persona = classifyPersona(next, ctx);
  return next;
}

export function advanceCoinStage(profile: PetBehaviorProfile, stage: 0 | 1 | 2 | 3, now = Date.now()): PetBehaviorProfile {
  if (stage <= profile.coinStage) return profile;
  return { ...profile, coinStage: stage, updatedAt: now };
}

export function dismissCategory(profile: PetBehaviorProfile, category: string, now = Date.now()): PetBehaviorProfile {
  return {
    ...profile,
    dismissedCategories: { ...profile.dismissedCategories, [category]: now },
    dismissalCounts: { ...(profile.dismissalCounts ?? {}), [category]: ((profile.dismissalCounts ?? {})[category] ?? 0) + 1 },
    updatedAt: now,
  };
}

export function isCategoryCoolingDown(profile: PetBehaviorProfile, category: string, cooldownMs: number, now = Date.now()): boolean {
  const at = profile.dismissedCategories[category];
  return typeof at === 'number' && now - at < cooldownMs;
}

