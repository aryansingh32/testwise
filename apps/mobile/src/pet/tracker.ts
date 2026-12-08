import {
  normalizePetRoute,
  resolvePetPageEntry,
  type PetBehaviorProfile,
  type PetContextDto,
  type PetPersona,
} from '@testwise/shared';

export type { PetBehaviorProfile, PetPersona };

function sanitizeCountRecord(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeStringArray(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(-maxLen);
}

function incrementCurrentSessionInteractions(counts: number[] | undefined, sessions: number): number[] {
  const prev = Array.isArray(counts) ? [...counts] : [];
  if (prev.length === 0) return [1];
  const targetLen = Math.max(prev.length, Math.min(30, sessions));
  if (targetLen > prev.length) {
    // Pad only for current session boundary; never fabricate past activity counts beyond 0.
    while (prev.length < targetLen - 1) prev.push(0);
    prev.push(1);
    return prev.slice(-30);
  }
  prev[prev.length - 1] = (prev[prev.length - 1] ?? 0) + 1;
  return prev.slice(-30);
}

function deriveActionBucket(anchorId: string): string | null {
  if (anchorId.startsWith('duel.') || anchorId === 'home.battle') return 'duel';
  if (
    anchorId.startsWith('contest.') ||
    anchorId.startsWith('arena.') ||
    anchorId === 'home.contest' ||
    anchorId === 'home.tournaments'
  ) {
    return 'contest';
  }
  if (anchorId === 'home.rewards' || anchorId === 'wallet.rewards' || anchorId === 'home.missions') {
    return 'daily_reward';
  }
  if (anchorId.startsWith('store.') || anchorId.startsWith('series.') || anchorId === 'home.exams') {
    return 'explore';
  }
  return null;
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
    interactionCounts: [],
    recommendationShows: 0,
    recommendationFollows: 0,
    conversions: 0,
    actionCounts: {},
    shares: 0,
  };
}

export function normalizeBehaviorProfile(raw: unknown): PetBehaviorProfile {
  const base = createInitialBehaviorProfile();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const r = raw as Partial<PetBehaviorProfile>;

  const interactionCounts = Array.isArray(r.interactionCounts)
    ? r.interactionCounts.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0).slice(-30)
    : [];

  return {
    sessions: typeof r.sessions === 'number' && Number.isFinite(r.sessions) && r.sessions >= 1 ? Math.floor(r.sessions) : 1,
    coinStage: r.coinStage === 1 || r.coinStage === 2 || r.coinStage === 3 ? r.coinStage : 0,
    routeVisits: sanitizeCountRecord(r.routeVisits),
    anchorClicks: sanitizeCountRecord(r.anchorClicks),
    topupVisits: typeof r.topupVisits === 'number' && Number.isFinite(r.topupVisits) && r.topupVisits >= 0 ? r.topupVisits : 0,
    arenaVisits: typeof r.arenaVisits === 'number' && Number.isFinite(r.arenaVisits) && r.arenaVisits >= 0 ? r.arenaVisits : 0,
    arenaActions: typeof r.arenaActions === 'number' && Number.isFinite(r.arenaActions) && r.arenaActions >= 0 ? r.arenaActions : 0,
    dismissedCategories: sanitizeCountRecord(r.dismissedCategories),
    dismissalCounts: sanitizeCountRecord(r.dismissalCounts),
    clickedAdIds: sanitizeStringArray(r.clickedAdIds, 30),
    recentTrail: sanitizeStringArray(r.recentTrail, 12),
    persona:
      r.persona === 'competitor' ||
      r.persona === 'scholar' ||
      r.persona === 'earner' ||
      r.persona === 'ready_to_topup'
        ? r.persona
        : 'newcomer',
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : base.updatedAt,
    interactionCounts,
    recommendationShows:
      typeof r.recommendationShows === 'number' && Number.isFinite(r.recommendationShows) && r.recommendationShows >= 0
        ? r.recommendationShows
        : 0,
    recommendationFollows:
      typeof r.recommendationFollows === 'number' && Number.isFinite(r.recommendationFollows) && r.recommendationFollows >= 0
        ? r.recommendationFollows
        : 0,
    conversions:
      typeof r.conversions === 'number' && Number.isFinite(r.conversions) && r.conversions >= 0 ? r.conversions : 0,
    actionCounts: sanitizeCountRecord(r.actionCounts),
    shares: typeof r.shares === 'number' && Number.isFinite(r.shares) && r.shares >= 0 ? r.shares : 0,
    ...(typeof r.accuracyTrend === 'number' && Number.isFinite(r.accuracyTrend) ? { accuracyTrend: r.accuracyTrend } : {}),
    ...(typeof r.ratingTrend === 'number' && Number.isFinite(r.ratingTrend) ? { ratingTrend: r.ratingTrend } : {}),
    ...(typeof r.avgSessionLengthMs === 'number' && Number.isFinite(r.avgSessionLengthMs) && r.avgSessionLengthMs >= 0
      ? { avgSessionLengthMs: r.avgSessionLengthMs }
      : {}),
  };
}

/** Merges authoritative server session & dismissal memory into the local behavior profile. */
export function mergeServerMemory(
  profile: PetBehaviorProfile,
  ctx: PetContextDto | null | undefined,
  now = Date.now(),
): PetBehaviorProfile {
  const memory = ctx?.memory;
  if (!memory) return profile;

  const serverSessions =
    typeof memory.sessionsCount === 'number' && Number.isFinite(memory.sessionsCount) && memory.sessionsCount >= 1
      ? Math.floor(memory.sessionsCount)
      : 1;
  const nextSessions = Math.max(profile.sessions, serverSessions);

  const mergedDismissals: Record<string, number> = { ...profile.dismissalCounts };
  let changed = nextSessions !== profile.sessions;

  for (const [category, rawCount] of Object.entries(memory.dismissalCounts ?? {})) {
    if (category === '__proto__' || category === 'constructor' || category === 'prototype') continue;
    if (typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount > 0) {
      const serverCount = Math.floor(rawCount);
      if (serverCount > (mergedDismissals[category] ?? 0)) {
        mergedDismissals[category] = serverCount;
        changed = true;
      }
    }
  }

  if (!changed) return profile;

  const next: PetBehaviorProfile = {
    ...profile,
    sessions: nextSessions,
    dismissalCounts: mergedDismissals,
    updatedAt: now,
  };
  next.persona = classifyPersona(next, ctx);
  return next;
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
    (routes['/series/:slug'] ?? 0) +
    (routes['/analysis'] ?? 0) +
    (routes['/mistakes'] ?? 0);

  const canMinorTopUp = !(ctx?.user.isMinor && ctx.user.minorTopUpAllowed === false);
  const canMinorPaid = !(ctx?.user.isMinor && ctx.user.minorPaidEntryAllowed === false);
  const cheapestEntry = canMinorPaid
    ? (ctx?.competitions.featuredContests.find((c) => c.entryMode === 'PAID' && !c.registered && c.eligible === true)?.entryCoins ??
        (ctx?.duels.eligibleForPaid !== false ? ctx?.duels.cheapestPaidOffer?.entryCoins : undefined) ??
        0)
    : 0;

  if (
    ctx?.wallet.topUpEnabled &&
    canMinorTopUp &&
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
  const canonical = resolvePetPageEntry(path)?.routePattern ?? normalizePetRoute(path);
  const routeVisits = { ...profile.routeVisits, [canonical]: (profile.routeVisits[canonical] ?? 0) + 1 };
  const isArena = canonical === '/arena' || canonical.startsWith('/tournament/') || canonical.startsWith('/duels');
  const next: PetBehaviorProfile = {
    ...profile,
    routeVisits,
    topupVisits: profile.topupVisits + (canonical.startsWith('/wallet/topup') ? 1 : 0),
    arenaVisits: profile.arenaVisits + (isArena ? 1 : 0),
    recentTrail: [...profile.recentTrail.filter((x) => x !== canonical), canonical].slice(-12),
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

  const bucket = deriveActionBucket(anchorId);
  const nextActionCounts = bucket
    ? { ...(profile.actionCounts ?? {}), [bucket]: ((profile.actionCounts ?? {})[bucket] ?? 0) + 1 }
    : (profile.actionCounts ?? {});

  const next: PetBehaviorProfile = {
    ...profile,
    coinStage,
    anchorClicks,
    arenaActions: profile.arenaActions + (isArenaAction ? 1 : 0),
    interactionCounts: incrementCurrentSessionInteractions(profile.interactionCounts, profile.sessions),
    actionCounts: nextActionCounts,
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

export function recordRecommendationShown(profile: PetBehaviorProfile, now = Date.now()): PetBehaviorProfile {
  return {
    ...profile,
    recommendationShows: (profile.recommendationShows ?? 0) + 1,
    updatedAt: now,
  };
}

export function recordRecommendationFollowed(
  profile: PetBehaviorProfile,
  actionKey?: string,
  now = Date.now(),
): PetBehaviorProfile {
  const actionCounts = actionKey
    ? { ...(profile.actionCounts ?? {}), [actionKey]: ((profile.actionCounts ?? {})[actionKey] ?? 0) + 1 }
    : (profile.actionCounts ?? {});
  return {
    ...profile,
    recommendationFollows: (profile.recommendationFollows ?? 0) + 1,
    interactionCounts: incrementCurrentSessionInteractions(profile.interactionCounts, profile.sessions),
    actionCounts,
    updatedAt: now,
  };
}

export function recordConversion(
  profile: PetBehaviorProfile,
  actionKey?: string,
  now = Date.now(),
): PetBehaviorProfile {
  const actionCounts = actionKey
    ? { ...(profile.actionCounts ?? {}), [actionKey]: ((profile.actionCounts ?? {})[actionKey] ?? 0) + 1 }
    : (profile.actionCounts ?? {});
  return {
    ...profile,
    conversions: (profile.conversions ?? 0) + 1,
    actionCounts,
    updatedAt: now,
  };
}

export function recordShare(profile: PetBehaviorProfile, now = Date.now()): PetBehaviorProfile {
  return {
    ...profile,
    shares: (profile.shares ?? 0) + 1,
    updatedAt: now,
  };
}

export function updateLearningTrends(
  profile: PetBehaviorProfile,
  metrics: { accuracyTrend?: number; ratingTrend?: number; avgSessionLengthMs?: number },
  now = Date.now(),
): PetBehaviorProfile {
  return {
    ...profile,
    ...(typeof metrics.accuracyTrend === 'number' && Number.isFinite(metrics.accuracyTrend)
      ? { accuracyTrend: metrics.accuracyTrend }
      : {}),
    ...(typeof metrics.ratingTrend === 'number' && Number.isFinite(metrics.ratingTrend)
      ? { ratingTrend: metrics.ratingTrend }
      : {}),
    ...(typeof metrics.avgSessionLengthMs === 'number' &&
    Number.isFinite(metrics.avgSessionLengthMs) &&
    metrics.avgSessionLengthMs >= 0
      ? { avgSessionLengthMs: metrics.avgSessionLengthMs }
      : {}),
    updatedAt: now,
  };
}

export function isCategoryCoolingDown(profile: PetBehaviorProfile, category: string, cooldownMs: number, now = Date.now()): boolean {
  const at = profile.dismissedCategories[category];
  return typeof at === 'number' && now - at < cooldownMs;
}
