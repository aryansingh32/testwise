import {
  PET_DEFAULT_EVENT_RULES,
  formatRupees,
  normalizePetRoute,
  petProtectedRoute,
  petRouteMatches,
  petRouteMode,
  resolvePetPageEntry,
  type PetConfig,
  type PetContextDto,
  type PetEventRule,
  type PetFeatureGate,
  type PetFunnelGoal,
  type PetKnowledgeEntry,
  type PetMicroEventId,
  type PetPreferences,
  type PetServerRecommendation,
  type PublicAppConfig,
  type UserPsychologyProfile,
} from '@testwise/shared';
import type { PetDecisionResult } from './decisionEngine';
import type { PetMicroEvent } from './events';
import type {
  PetCoinShortfallIntent,
  PetPaymentFailureIntent,
  PetPaymentSuccessIntent,
} from './intent';
import type { RevenueAction } from './revenueOptimizer';
import { isCategoryCoolingDown, type PetBehaviorProfile } from './tracker';

const DEFAULT_EVENT_RULES_BY_ID = new Map<PetMicroEventId, PetEventRule>(
  PET_DEFAULT_EVENT_RULES.map((rule) => [rule.id, rule]),
);

export function renderPetTemplate(template: string, vars: Record<string, string | number | undefined>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const val = vars[key];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function isFeatureEnabled(
  gate: PetFeatureGate,
  config: PublicAppConfig | null | undefined,
  ticketsEnabled = true,
): boolean {
  if (gate === 'none') return true;
  const flags = config?.['features.flags'];
  const wallet = config?.['wallet.settings'];
  const referral = config?.['referral.settings'];
  switch (gate) {
    case 'store':
      return flags?.store !== false;
    case 'tournaments':
      return flags?.tournaments !== false;
    case 'duels':
      return flags?.duels !== false;
    case 'leaderboards':
      return flags?.leaderboards === true;
    case 'dailyMissions':
      return flags?.dailyMissions !== false;
    case 'wallet':
      return !!wallet?.enabled;
    case 'redemptions':
      return !!wallet?.enabled && !!wallet?.redemptionsEnabled;
    case 'referrals':
      return !!wallet?.enabled && !!wallet?.automaticCoinGrantsEnabled && !!referral?.enabled;
    case 'supportTickets':
      return ticketsEnabled;
    default:
      return true;
  }
}

export function pageLabel(path: string, hi: boolean): string {
  const entry = resolvePetPageEntry(path);
  if (entry) return hi ? entry.titleHi : entry.titleEn;
  return hi ? 'यह पेज' : 'this page';
}

export function knowledgeForRoute(
  path: string,
  settings: PetConfig,
  appConfig: PublicAppConfig | null | undefined,
  ticketsEnabled = true,
): PetKnowledgeEntry | null {
  const candidates = settings.knowledge.filter(
    (k) => k.enabled && isFeatureEnabled(k.requiresFlag, appConfig, ticketsEnabled) && k.routes.some((r) => petRouteMatches(r, path)),
  );
  return candidates.find((k) => petRouteMatches(k.routes[0], path)) ?? candidates[0] ?? null;
}

export interface PetAdvice {
  text: string;
  actionLabel?: string;
  actionRoute?: string;
  secondaryActionLabel?: string;
  secondaryActionRoute?: string;
  scrollAnchorId?: string;
  copyText?: string;
  copyLabel?: string;
  shareText?: string;
  shareLabel?: string;
}

export interface PetContextualAssistantAction {
  id: string;
  labelEn: string;
  labelHi: string;
  titleEn?: string;
  titleHi?: string;
  detailEn?: string;
  detailHi?: string;
  badgeEn?: string;
  badgeHi?: string;
  route?: string;
  subTab?: string;
  scrollAnchorId?: string;
  funnel?: PetFunnelGoal;
  campaignId?: string;
  variantId?: string;
  kind: 'learn' | 'continue' | 'review' | 'compete' | 'store' | 'wallet' | 'support' | 'guide';
}

export interface PetContextualQuickReply {
  id: string;
  labelEn: string;
  labelHi: string;
  replyEn: string;
  replyHi: string;
  funnel?: PetFunnelGoal;
  actionLabelEn?: string;
  actionLabelHi?: string;
  route?: string;
  subTab?: string;
  scrollAnchorId?: string;
}

export interface PetContextualAssistantView {
  summaryEn: string;
  summaryHi: string;
  subTabLabelEn?: string;
  subTabLabelHi?: string;
  actions: PetContextualAssistantAction[];
  quickReplies?: PetContextualQuickReply[];
}

export interface PetAssistantBuildOptions {
  subTab?: string;
  viewState?: string;
  revenueActions?: RevenueAction[];
  decision?: PetDecisionResult | null;
  psychologyProfile?: UserPsychologyProfile | null;
}

export interface PetQuickAnswerResult {
  answered: boolean;
  text: string;
  actionLabel?: string;
  actionRoute?: string;
  secondaryLabel?: string;
  secondaryRoute?: string;
  quickReplies?: PetContextualQuickReply[];
}

function canMinorTopUp(ctx: PetContextDto | null | undefined): boolean {
  return !(ctx?.user.isMinor && ctx.user.minorTopUpAllowed === false);
}

function canMinorPaidEntry(ctx: PetContextDto | null | undefined): boolean {
  return !(ctx?.user.isMinor && ctx.user.minorPaidEntryAllowed === false);
}

function isContestEligible(
  contest: PetContextDto['competitions']['featuredContests'][number],
  ctx: PetContextDto,
): boolean {
  if (contest.registered || contest.seatsLeft <= 0) return false;
  if (contest.eligible !== true) return false;
  if (contest.entryMode === 'PAID' && !canMinorPaidEntry(ctx)) return false;
  return true;
}

function getEligibleContests(ctx: PetContextDto | null | undefined) {
  if (!ctx) return [];
  return (ctx.competitions.featuredContests ?? []).filter((c) => isContestEligible(c, ctx));
}

function canRecommendPaidDuel(ctx: PetContextDto | null | undefined): boolean {
  if (!ctx) return false;
  return Boolean(
    ctx.duels.enabled &&
      ctx.duels.paidEnabled &&
      ctx.duels.eligibleForPaid !== false &&
      canMinorPaidEntry(ctx) &&
      (ctx.duels.cheapestPaidOffer ? ctx.duels.cheapestPaidOffer.eligible !== false : true),
  );
}

function resolveRewardBalance(
  reward: NonNullable<NonNullable<PetContextDto['commerce']>['nextReward']>,
  ctx: PetContextDto,
) {
  const allowsPurchased = Boolean(reward.allowPurchasedCoins) && reward.kind !== 'UPI_CASH';
  const relevantBalance = allowsPurchased ? ctx.wallet.availableCoins : ctx.wallet.earnedCoins;
  const need = Math.max(0, reward.coinCost - relevantBalance);
  const canTopUp = allowsPurchased && ctx.wallet.topUpEnabled && canMinorTopUp(ctx);
  return { allowsPurchased, relevantBalance, need, canTopUp };
}

function buildJoinReferralPath(code: string, rawShareUrl?: string): string {
  const cleanCode = code.trim();
  if (!cleanCode) return '/wallet/referral';
  const encoded = encodeURIComponent(cleanCode);
  if (rawShareUrl && /^https?:\/\//i.test(rawShareUrl)) {
    if (/[?&]ref=/.test(rawShareUrl)) return rawShareUrl;
    if (/[?&]code=/.test(rawShareUrl)) return rawShareUrl.replace(/([?&])code=/, '$1ref=');
  }
  return `/join?ref=${encoded}`;
}

function getLiveDiscountEvents(ctx: PetContextDto | null | undefined, now: number) {
  return (ctx?.commerce?.activeDiscountEvents ?? []).filter((ev) => {
    const endMs = Date.parse(ev.endsAt);
    return Number.isFinite(endMs) && endMs > now;
  });
}

function formatRealCountdown(endsAtIso: string, now: number, hi: boolean): string {
  const endMs = Date.parse(endsAtIso);
  if (!Number.isFinite(endMs) || endMs <= now) return '';
  const diffMs = endMs - now;
  const totalMinutes = Math.max(1, Math.floor(diffMs / 60_000));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) {
    return hi ? `${days} दिन ${hours} घंटे` : `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return hi ? `${hours} घंटे ${mins} मिनट` : `${hours}h ${mins}m`;
  }
  return hi ? `${mins} मिनट` : `${mins}m`;
}

function adActionRoute(ad: PetContextDto['promotions']['ads'][number]): string | undefined {
  if (ad.linkTarget && !/^[a-zA-Z0-9_-]+$/.test(ad.linkTarget)) return undefined;
  if (ad.linkType === 'TOURNAMENT' && ad.linkTarget) return `/tournament/${ad.linkTarget}`;
  if (ad.linkType === 'SERIES' && ad.linkTarget) return `/series/${ad.linkTarget}`;
  if (ad.linkType === 'EXAM') return '/arena';
  return undefined;
}

export function ruleById(settings: PetConfig, id: PetMicroEventId) {
  return settings.eventRules.find((r) => r.id === id);
}

function ruleCooldownMs(rule: PetEventRule | undefined, fallbackSeconds: number): number {
  const sec =
    typeof rule?.cooldownSeconds === 'number' && Number.isFinite(rule.cooldownSeconds)
      ? rule.cooldownSeconds
      : fallbackSeconds;
  return Math.max(0, sec * 1000);
}

function resolveRuleCopy(
  rule: PetEventRule | undefined,
  fallbackEn: string,
  fallbackHi: string,
  vars: Record<string, string | number | undefined> = {},
  options?: { preferComputedUnlessCustomized?: boolean },
): { messageEn: string; messageHi: string } {
  const def = rule ? DEFAULT_EVENT_RULES_BY_ID.get(rule.id) : undefined;
  const hasPlaceholders = (s: string | undefined) => Boolean(s && /\{\{\w+\}\}/.test(s));

  const customEn = Boolean(rule?.en?.trim() && (!def || rule.en.trim() !== def.en.trim()));
  const customHi = Boolean(rule?.hi?.trim() && (!def || rule.hi.trim() !== def.hi.trim()));

  const useRuleEn = Boolean(
    rule?.en?.trim() &&
      (customEn || (!options?.preferComputedUnlessCustomized && hasPlaceholders(rule.en))),
  );
  const useRuleHi = Boolean(
    rule?.hi?.trim() &&
      (customHi || (!options?.preferComputedUnlessCustomized && hasPlaceholders(rule.hi))),
  );

  return {
    messageEn: useRuleEn && rule?.en ? renderPetTemplate(rule.en, vars) : fallbackEn,
    messageHi: useRuleHi && rule?.hi ? renderPetTemplate(rule.hi, vars) : fallbackHi,
  };
}

export function buildNextPracticeAdvice(
  ctx: PetContextDto | null,
  appConfig: PublicAppConfig | null | undefined,
  hi: boolean,
): PetAdvice {
  const storeOn = appConfig?.['features.flags']?.store !== false;
  if (!ctx) {
    return {
      text: hi
        ? 'अभी आपका अभ्यास डेटा लोड नहीं हो सका। अभ्यास पेज पर जाकर अपनी परीक्षा के टेस्ट देखें।'
        : 'Your activity summary is unavailable right now. Browse available tests on the Practice tab.',
      ...(storeOn ? { actionLabel: hi ? 'अभ्यास खोलें' : 'Open Practice', actionRoute: '/store' } : {}),
    };
  }

  if (ctx.learning.unfinishedAttempt) {
    const a = ctx.learning.unfinishedAttempt;
    const title = hi ? a.titleHi || a.titleEn : a.titleEn;
    return {
      text: hi
        ? `आपका टेस्ट "${title}" अभी बीच में है (${a.answered}/${a.total} प्रश्न)। पहले इसे पूरा करना सबसे अच्छा रहेगा।`
        : `You have an unfinished test "${title}" (${a.answered}/${a.total} answered). Continuing it is the best next step.`,
      actionLabel: hi ? 'टेस्ट जारी रखें' : 'Continue test',
      actionRoute: `/exam/${a.attemptId}`,
    };
  }

  if (ctx.learning.mistakesCount > 0 && ctx.learning.weakSubject && ctx.learning.weakSubject.accuracy < 75) {
    const subj = hi ? ctx.learning.weakSubject.nameHi || ctx.learning.weakSubject.nameEn : ctx.learning.weakSubject.nameEn;
    return {
      text: hi
        ? `${subj} में आपकी सटीकता ${ctx.learning.weakSubject.accuracy}% है और समीक्षा के लिए ${ctx.learning.mistakesCount} गलत प्रश्न हैं। इन्हें सुधारकर 1v1 मुकाबले में बेहतर प्रदर्शन करें!`
        : `Your accuracy in ${subj} is ${ctx.learning.weakSubject.accuracy}%, with ${ctx.learning.mistakesCount} missed question(s) ready to review. Fixing these gives you an edge in 1v1 Battles!`,
      actionLabel: hi ? 'गलतियाँ सुधारें' : 'Review mistakes',
      actionRoute: '/mistakes',
      ...(ctx.duels.enabled ? { secondaryActionLabel: hi ? '1v1 मुकाबला' : '1v1 Battle', secondaryActionRoute: '/arena?tab=quiz_battle' } : {}),
    };
  }

  if (ctx.learning.mistakesCount > 0) {
    return {
      text: hi
        ? `पिछले टेस्ट के ${ctx.learning.mistakesCount} गलत प्रश्न समीक्षा के लिए तैयार हैं। इन्हें दोहराने से प्रतियोगिता रैंक जल्दी बढ़ती है।`
        : `You have ${ctx.learning.mistakesCount} missed question(s) from recent attempts. Reviewing them builds accuracy fast for tournaments!`,
      actionLabel: hi ? 'गलतियाँ देखें' : 'Fix mistakes',
      actionRoute: '/mistakes',
    };
  }

  if (ctx.learning.enrolledSeries && ctx.learning.enrolledSeries.completedTests < ctx.learning.enrolledSeries.totalTests) {
    const s = ctx.learning.enrolledSeries;
    const title = hi ? s.titleHi || s.titleEn : s.titleEn;
    return {
      text: hi
        ? `सीरीज़ "${title}" में आपने ${s.completedTests}/${s.totalTests} टेस्ट पूरे किए हैं। अगला टेस्ट हल करें।`
        : `In "${title}", you’ve completed ${s.completedTests} of ${s.totalTests} tests. Try the next paper.`,
      actionLabel: hi ? 'सीरीज़ खोलें' : 'Open series',
      actionRoute: `/series/${s.slug}`,
    };
  }

  if (ctx.learning.testsCompleted === 0) {
    const exam = ctx.user.examNames[0] ? (hi ? ctx.user.examNames[0].hi || ctx.user.examNames[0].en : ctx.user.examNames[0].en) : '';
    return {
      text: hi
        ? `${exam ? `${exam} के लिए ` : ''}अभी तक कोई टेस्ट सबमिट नहीं हुआ है। अभ्यास में मुफ़्त झलक टेस्ट से शुरुआत कर अपनी सटीकता परखें।`
        : `No tests submitted yet${exam ? ` for ${exam}` : ''}. Start with a free preview mock in Practice tests to build accuracy before joining contests.`,
      ...(storeOn ? { actionLabel: hi ? 'अभ्यास शुरू करें' : 'Start practising', actionRoute: '/store' } : { actionLabel: hi ? 'मेरे टेस्ट देखें' : 'View My Tests', actionRoute: '/tests' }),
      ...(ctx.duels.enabled ? { secondaryActionLabel: hi ? '1v1 आज़माएँ' : 'Try 1v1', secondaryActionRoute: '/arena?tab=quiz_battle' } : {}),
    };
  }

  if (!ctx.user.goalCompletedToday) {
    const rem = Math.max(1, ctx.user.dailyGoalQuestions - ctx.user.answeredToday);
    const match = ctx.commerce?.recommendedSeries?.[0];
    const matchTitle = match ? (hi ? match.titleHi || match.titleEn : match.titleEn) : '';
    const extraEn = match
      ? ` You can also try "${matchTitle}"${match.freeTestCount > 0 ? ` (${match.freeTestCount} free preview test(s))` : ''}.`
      : '';
    const extraHi = match
      ? ` आप "${matchTitle}" भी देख सकते हैं${match.freeTestCount > 0 ? ` (${match.freeTestCount} मुफ़्त टेस्ट उपलब्ध)` : ''}।`
      : '';
    return {
      text: hi
        ? `आज का लक्ष्य पूरा करने के लिए ${rem} प्रश्न और हल करें (वर्तमान औसत सटीकता ${ctx.learning.averageAccuracy}%)।${extraHi}`
        : ctx.learning.testsCompleted > 0 || ctx.user.answeredToday > 0
          ? `Answer ${rem} more question(s) to finish today’s goal (current average accuracy: ${ctx.learning.averageAccuracy}%).${extraEn}`
          : `Answer ${rem} quick question(s) to start today’s study goal.${extraEn}`,
      ...(match && storeOn
        ? { actionLabel: hi ? 'सीरीज़ देखें' : 'View series', actionRoute: `/series/${match.slug}`, secondaryActionLabel: hi ? 'अभ्यास खोलें' : 'All practice', secondaryActionRoute: '/store' }
        : storeOn
          ? { actionLabel: hi ? 'अभ्यास करें' : 'Practise now', actionRoute: '/store' }
          : {}),
    };
  }

  const fitSeries = ctx.commerce?.recommendedSeries?.[0];
  return {
    text: hi
      ? `आज का लक्ष्य पूरा हो चुका है (${ctx.learning.averageAccuracy}% सटीकता)! अब 1v1 मुकाबला या लाइव प्रतियोगिता खेलकर अपनी तैयारी परखने का सही समय है!`
      : `Today’s goal is complete (${ctx.learning.averageAccuracy}% accuracy)! Jump into a 1v1 Battle or Live Contest now to put your skills to work!`,
    actionLabel: hi ? 'प्रतियोगिता खोलें' : 'Open Compete',
    actionRoute: '/arena',
    ...(fitSeries && storeOn
      ? {
          secondaryActionLabel: hi ? 'उपयुक्त सीरीज़' : 'Matching series',
          secondaryActionRoute: `/series/${fitSeries.slug}`,
        }
      : {
          secondaryActionLabel: hi ? 'विश्लेषण देखें' : 'View Analysis',
          secondaryActionRoute: '/analysis',
        }),
  };
}

export function buildProgressAdvice(ctx: PetContextDto | null, hi: boolean, _profile?: PetBehaviorProfile): PetAdvice {
  if (!ctx) {
    return {
      text: hi ? 'अभी प्रगति डेटा उपलब्ध नहीं है। थोड़ी देर बाद फिर देखें।' : 'Progress details are unavailable right now. Please try again shortly.',
    };
  }
  const remXp = Math.max(0, ctx.user.xpForNextLevel - ctx.user.xpIntoLevel);

  const parts = hi
    ? [
        `${ctx.user.firstName} · स्तर ${ctx.user.level} (${ctx.user.xp} XP, अगले स्तर के लिए ${remXp} XP)`,
        `आज: ${ctx.user.answeredToday}/${ctx.user.dailyGoalQuestions} प्रश्न · स्ट्रीक: ${ctx.user.streakDays} दिन`,
        ctx.wallet.enabled
          ? `कॉइन: ${ctx.wallet.availableCoins} (अर्जित ${ctx.wallet.earnedCoins}, खरीदे ${ctx.wallet.purchasedCoins}) · ड्यूल रेटिंग: ${ctx.duels.rating} (${ctx.duels.tierNameHi})`
          : `ड्यूल रेटिंग: ${ctx.duels.rating}`,
        ctx.learning.testsCompleted > 0
          ? `पूरे टेस्ट: ${ctx.learning.testsCompleted} · औसत सटीकता: ${ctx.learning.averageAccuracy}%`
          : 'अभी तक कोई टेस्ट पूरा नहीं हुआ है',
      ]
    : [
        `${ctx.user.firstName} · Level ${ctx.user.level} (${ctx.user.xp} XP, ${remXp} XP to next level)`,
        `Today: ${ctx.user.answeredToday}/${ctx.user.dailyGoalQuestions} questions · Streak: ${ctx.user.streakDays} day(s)`,
        ctx.wallet.enabled
          ? `Coins: ${ctx.wallet.availableCoins} (${ctx.wallet.earnedCoins} earned, ${ctx.wallet.purchasedCoins} purchased) · 1v1 Rating: ${ctx.duels.rating} (${ctx.duels.tierName})`
          : `1v1 Rating: ${ctx.duels.rating}`,
        ctx.learning.testsCompleted > 0
          ? `Tests done: ${ctx.learning.testsCompleted} · Avg accuracy: ${ctx.learning.averageAccuracy}%`
          : 'No submitted tests yet',
      ];
  return {
    text: parts.join('\n'),
    actionLabel: hi ? 'विश्लेषण खोलें' : 'Open Analysis',
    actionRoute: '/analysis',
    ...(ctx.wallet.enabled ? { secondaryActionLabel: hi ? 'वॉलेट देखें' : 'Open Wallet', secondaryActionRoute: '/wallet' } : {}),
  };
}

export function buildContestAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (!ctx) {
    return {
      text: hi ? 'प्रतियोगिता सूची देखने के लिए अखाड़ा खोलें।' : 'Open Compete to check live and upcoming contests.',
      actionLabel: hi ? 'अखाड़ा खोलें' : 'Open Compete',
      actionRoute: '/arena',
    };
  }

  const lines: string[] = [];
  const next = ctx.competitions.upcomingRegistered[0];
  if (next) {
    const title = hi ? next.titleHi || next.titleEn : next.titleEn;
    lines.push(
      hi
        ? `पंजीकृत: "${title}" (${next.minutesUntilStart <= 60 ? `${next.minutesUntilStart} मिनट में शुरू` : 'जल्द शुरू'})`
        : `Registered: "${title}" (${next.minutesUntilStart <= 60 ? `starts in ${next.minutesUntilStart}m` : 'upcoming'})`,
    );
  }

  const eligibleContests = getEligibleContests(ctx);
  const featured = eligibleContests[0];
  if (featured) {
    const title = hi ? featured.titleHi || featured.titleEn : featured.titleEn;
    const entry =
      featured.entryMode === 'FREE'
        ? hi
          ? 'मुफ़्त प्रवेश'
          : 'Free entry'
        : hi
          ? `${featured.entryCoins} कॉइन शुल्क`
          : `${featured.entryCoins} Coins entry`;
    const prize =
      featured.prizePoolCoins > 0
        ? hi
          ? `इनाम पूल: ${featured.prizePoolCoins} कॉइन`
          : `Prize pool: ${featured.prizePoolCoins} Coins`
        : '';
    const rules = (hi ? featured.rulesSummaryHi || featured.rulesSummaryEn : featured.rulesSummaryEn) ?? '';
    lines.push(
      hi
        ? `प्रमुख प्रतियोगिता: "${title}" [${featured.format}] · ${entry} · ${featured.questionCount} प्रश्न/${featured.durationMinutes} मिनट${prize ? ` · ${prize}` : ''}${featured.seatsLeft <= 10 ? ` · ${featured.seatsLeft} सीटें शेष` : ''}`
        : `Featured: "${title}" [${featured.format}] · ${entry} · ${featured.questionCount} Qs / ${featured.durationMinutes}m${prize ? ` · ${prize}` : ''}${featured.seatsLeft <= 10 ? ` · ${featured.seatsLeft} seats left` : ''}`,
    );
    if (rules) lines.push(hi ? `नियम: ${rules}` : `Rules: ${rules}`);
  }

  const ad = ctx.promotions?.ads?.find((a) => a.active !== false && a.placement !== 'HERO_CAROUSEL' && a.placement !== 'STORE_CAROUSEL');
  if (ad) {
    const adTitle = hi ? ad.titleHi || ad.titleEn : ad.titleEn;
    lines.push(hi ? `विशेष सूचना: ${adTitle}` : `Spotlight notice: ${adTitle}`);
  }

  const canPaidDuel = canRecommendPaidDuel(ctx);

  if (lines.length === 0) {
    return {
      text: hi
        ? 'अभी आपके लिए कोई पात्र प्रतियोगिता नहीं दिख रही। आप तुरंत 1v1 ईएलओ अभ्यास मुकाबला खेलकर रेटिंग बढ़ा सकते हैं!'
        : 'No eligible contests starting right now — play a free Elo-rated 1v1 Battle anytime to build rating!',
      ...(ctx.duels.enabled
        ? {
            actionLabel: hi ? '1v1 खेलें' : 'Play 1v1 Battle',
            actionRoute: '/arena?tab=quiz_battle',
            secondaryActionLabel: hi ? 'प्रतियोगिता देखें' : 'Browse Compete',
            secondaryActionRoute: '/arena',
          }
        : {
            actionLabel: hi ? 'प्रतियोगिता देखें' : 'Browse Compete',
            actionRoute: '/arena',
          }),
    };
  }

  const primaryRoute = featured
    ? `/tournament/${featured.slug}`
    : next
      ? `/tournament/${next.slug}`
      : '/arena';

  return {
    text: lines.join('\n'),
    actionLabel: featured || next ? (hi ? 'नियम व विवरण देखें' : 'Open Contest & Rules') : hi ? 'अखाड़ा देखें' : 'Open Compete',
    actionRoute: primaryRoute,
    ...(ctx.duels.enabled
      ? {
          secondaryActionLabel: canPaidDuel ? (hi ? '1v1 व कॉइन मुकाबले' : '1v1 & Coin Battles') : hi ? '1v1 मुकाबला खेलें' : 'Play 1v1 Battle',
          secondaryActionRoute: canPaidDuel ? '/arena?tab=stake_duel' : '/arena?tab=quiz_battle',
        }
      : {}),
  };
}

export function buildReferralSharePayload(ctx: PetContextDto | null, hi: boolean): { code: string | null; shareText: string | null } {
  if (!ctx?.referral.enabled || !ctx.referral.code) return { code: null, shareText: null };
  const joinUrl = buildJoinReferralPath(ctx.referral.code, ctx.referral.shareUrl);
  const inviteeBonus = ctx.referral.signupBonusCoins;
  const shareText = hi
    ? `Testwise पर मेरे साथ मॉक टेस्ट अभ्यास करें!${inviteeBonus > 0 ? ` लागू शर्तों के तहत नए उपयोगकर्ता को ${inviteeBonus} कॉइन साइन-अप बोनस मिल सकता है —` : ''} मेरा कोड ${ctx.referral.code} उपयोग करें: ${joinUrl}`
    : `Practice mock tests & live contests with me on Testwise! Use my invite code ${ctx.referral.code}${inviteeBonus > 0 ? ` (invited friends receive ${inviteeBonus} Coins under active terms)` : ''}\n${joinUrl}`;
  return { code: ctx.referral.code, shareText };
}

export function buildRewardedAdAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (ctx?.rewardedAds?.available && ctx.rewardedAds.dailyRemaining > 0) {
    return {
      text: hi
        ? `रिवार्डेड विज्ञापन उपलब्ध है: पूरा देखने पर ${ctx.rewardedAds.rewardCoins} कॉइन मिलते हैं (आज ${ctx.rewardedAds.dailyRemaining}/${ctx.rewardedAds.dailyCap} शेष)।`
        : `Rewarded ad ready: watch a verified ad for ${ctx.rewardedAds.rewardCoins} Coins (${ctx.rewardedAds.dailyRemaining}/${ctx.rewardedAds.dailyCap} left today).`,
      actionLabel: hi ? 'वॉलेट खोलें' : 'Open Wallet',
      actionRoute: '/wallet',
    };
  }
  return {
    text: hi
      ? 'रिवार्डेड वीडियो विज्ञापन अभी सक्रिय नहीं हैं। आप दैनिक चेक-इन और पात्र रेफ़रल से मुफ़्त कॉइन पा सकते हैं।'
      : 'Rewarded video ads are not currently active. You can earn free Coins from daily check-ins and eligible referrals.',
    actionLabel: hi ? 'वॉलेट देखें' : 'Open Wallet',
    actionRoute: '/wallet',
  };
}

export function buildSeriesFitAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  const s = ctx?.commerce?.recommendedSeries?.[0];
  if (!s) {
    return {
      text: hi
        ? 'अभी आपकी परीक्षा के लिए टेस्ट सीरीज़ स्टोर में देखें। पहले मुफ़्त झलक टेस्ट आज़मा सकते हैं।'
        : 'Browse Test Series matched to your exam in Practice — try available free preview tests first.',
      actionLabel: hi ? 'स्टोर खोलें' : 'Browse Store',
      actionRoute: '/store',
    };
  }
  const title = hi ? s.titleHi || s.titleEn : s.titleEn;
  const priceLine =
    s.priceCoins > 0
      ? hi
        ? `मूल्य: ${s.priceCoins} कॉइन`
        : `Price: ${s.priceCoins} Coins`
      : hi
        ? 'मुफ़्त प्रवेश'
        : 'Free access';
  return {
    text: hi
      ? `आपके लिए उपयुक्त सीरीज़: "${title}" (${s.totalTests} टेस्ट, ${s.freeTestCount} मुफ़्त झलक, ${priceLine})।`
      : `Good fit for your goal: "${title}" (${s.totalTests} tests, ${s.freeTestCount} free preview, ${priceLine}).`,
    actionLabel: hi ? 'सीरीज़ देखें' : 'Inspect Series',
    actionRoute: `/series/${s.slug}`,
  };
}

export function buildCoinsAndReferralAdvice(
  ctx: PetContextDto | null,
  _appConfig: PublicAppConfig | null | undefined,
  hi: boolean,
  activeShortfall?: PetCoinShortfallIntent | null,
): PetAdvice {
  if (!ctx || !ctx.wallet.enabled) {
    return {
      text: hi ? 'वॉलेट विकल्प अभी उपलब्ध नहीं है। अभ्यास जारी रखें!' : 'Wallet features are currently disabled. Keep building XP & accuracy!',
    };
  }

  const parts: string[] = [
    hi
      ? `${ctx.user.firstName}, आपके पास ${ctx.wallet.availableCoins} कॉइन हैं (खरीदे: ${ctx.wallet.purchasedCoins}, अर्जित: ${ctx.wallet.earnedCoins})।`
      : `${ctx.user.firstName}, your balance is ${ctx.wallet.availableCoins} Coins (${ctx.wallet.purchasedCoins} purchased, ${ctx.wallet.earnedCoins} earned).`,
  ];

  const isMinorBlocked = !canMinorTopUp(ctx);
  const packs =
    ctx.commerce?.packs ??
    (ctx.wallet.cheapestPack
      ? [
          {
            ...ctx.wallet.cheapestPack,
            badgeEn: null,
            badgeHi: null,
            coinsPerRupee: Math.round(((ctx.wallet.cheapestPack.coins + ctx.wallet.cheapestPack.bonusCoins) / Math.max(1, ctx.wallet.cheapestPack.pricePaise / 100)) * 10) / 10,
          },
        ]
      : []);

  const shortfallIsEarnedOnlyReward = activeShortfall?.kind === 'reward';

  if (activeShortfall && activeShortfall.verifiedPriceCoins > ctx.wallet.availableCoins && !shortfallIsEarnedOnlyReward) {
    const need = Math.max(1, activeShortfall.verifiedPriceCoins - ctx.wallet.availableCoins);
    const title = hi ? activeShortfall.titleHi || activeShortfall.titleEn : activeShortfall.titleEn;
    const coverPack = packs.find((p) => p.coins + p.bonusCoins >= need) ?? packs[packs.length - 1];
    parts.push(
      hi
        ? `"${title}" के लिए ${activeShortfall.verifiedPriceCoins} कॉइन चाहिए — ${need} कॉइन कम हैं।`
        : `"${title}" requires ${activeShortfall.verifiedPriceCoins} Coins — you are ${need} Coins short.`,
    );
    if (!isMinorBlocked && ctx.wallet.topUpEnabled && coverPack) {
      parts.push(
        hi
          ? `सबसे सटीक पैक: "${coverPack.titleHi || coverPack.titleEn}" (${coverPack.coins}${coverPack.bonusCoins > 0 ? `+${coverPack.bonusCoins} बोनस` : ''} कॉइन, ${formatRupees(coverPack.pricePaise)})।`
          : `Closest covering pack: "${coverPack.titleEn}" (${coverPack.coins}${coverPack.bonusCoins > 0 ? `+${coverPack.bonusCoins} bonus` : ''} Coins for ${formatRupees(coverPack.pricePaise)}).`,
      );
    }
  } else if (ctx.commerce?.pendingOrFailedOrder) {
    const o = ctx.commerce.pendingOrFailedOrder;
    parts.push(
      o.status === 'FAILED'
        ? hi
          ? `पिछला भुगतान (${o.descriptionEn}, ${formatRupees(o.amountPaise)}) विफल रहा — ऑर्डर पेज से स्थिति जाँचें या सुरक्षित पुनः प्रयास करें।`
          : `A recent payment (${o.descriptionEn}, ${formatRupees(o.amountPaise)}) failed — inspect Orders or retry safely.`
        : hi
          ? `एक चेकआउट (${o.descriptionEn}, ${formatRupees(o.amountPaise)}) अभी लंबित है — पूरा करने के लिए ऑर्डर देखें।`
          : `You have a pending checkout (${o.descriptionEn}, ${formatRupees(o.amountPaise)}) — open Orders to verify.`,
    );
  } else if (!isMinorBlocked && ctx.wallet.topUpEnabled && packs.length > 0) {
    const starter = packs[0];
    const bestValue = [...packs].sort((a, b) => b.coinsPerRupee - a.coinsPerRupee)[0];
    const starterLine = hi
      ? `शुरुआती पैक: ${formatRupees(starter.pricePaise)} में ${starter.coins}${starter.bonusCoins > 0 ? `+${starter.bonusCoins} बोनस` : ''} कॉइन`
      : `Starter pack: ${starter.coins}${starter.bonusCoins > 0 ? `+${starter.bonusCoins} bonus` : ''} Coins for ${formatRupees(starter.pricePaise)}`;
    const valueLine =
      bestValue && bestValue.id !== starter.id
        ? hi
          ? ` · सर्वोत्तम मूल्य: ${formatRupees(bestValue.pricePaise)} में ${bestValue.coins}${bestValue.bonusCoins > 0 ? `+${bestValue.bonusCoins}` : ''} कॉइन (~${bestValue.coinsPerRupee}/₹)`
          : ` · Best value: ${bestValue.coins}${bestValue.bonusCoins > 0 ? `+${bestValue.bonusCoins}` : ''} Coins for ${formatRupees(bestValue.pricePaise)} (~${bestValue.coinsPerRupee}/₹)`
        : '';
    parts.push(`${starterLine}${valueLine}.`);
  } else {
    parts.push(
      hi
        ? 'कॉइन के उपयोग और उपलब्ध पुरस्कारों की शर्तें वॉलेट में देखें।'
        : 'Check the wallet for supported coin uses and the conditions of currently available rewards.',
    );
  }

  if (ctx.dailyRewards?.dailyClaimable) {
    parts.push(
      hi
        ? `मुफ़्त विकल्प: आज के चेक-इन से +${ctx.dailyRewards.nextDailyCoins} अर्जित कॉइन अभी पाएँ!`
        : `Free option: claim +${ctx.dailyRewards.nextDailyCoins} earned Coins from today’s check-in!`,
    );
  }

  const refShare = buildReferralSharePayload(ctx, hi);
  if (ctx.referral.enabled && ctx.referral.code) {
    const pending = ctx.referral.pendingFriends ?? 0;
    const summary = hi ? ctx.referral.termsSummaryHi : ctx.referral.termsSummaryEn;
    const bonusNote =
      ctx.referral.referrerSignupBonusCoins > 0
        ? hi
          ? `योग्य रेफ़रल पर आपको ${ctx.referral.referrerSignupBonusCoins} कॉइन बोनस मिलता है। `
          : `Qualified referrals earn you ${ctx.referral.referrerSignupBonusCoins} Coins. `
        : '';
    const pendingNote =
      pending > 0
        ? hi
          ? `लंबित निमंत्रण: ${pending}। `
          : `Pending friends: ${pending}. `
        : '';
    const claimNote =
      ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed
        ? hi
          ? 'आपके पास किसी मित्र का इनवाइट कोड है? आप इसे रेफ़रल पेज पर जोड़ सकते हैं। '
          : 'Have an invite code? You can claim it on the Referral page. '
        : '';
    parts.push(
      `${bonusNote}${pendingNote}${claimNote}${
        summary ||
        (hi
          ? `आपका रेफ़रल कोड ${ctx.referral.code} है। साझा करने से पहले रेफ़रल पेज पर लागू शर्तें और पात्रता देखें।`
          : `Your referral code is ${ctx.referral.code}. Review the current terms and eligibility on the referral page before sharing.`)
      }`.trim(),
    );
  }

  const canTopUp = !isMinorBlocked && ctx.wallet.topUpEnabled && !shortfallIsEarnedOnlyReward;
  return {
    text: parts.join('\n'),
    ...(ctx.commerce?.pendingOrFailedOrder
      ? { actionLabel: hi ? 'ऑर्डर देखें' : 'Check Order', actionRoute: `/orders/${ctx.commerce.pendingOrFailedOrder.id}` }
      : canTopUp
        ? {
            actionLabel: hi ? 'कॉइन टॉप-अप करें' : 'Top Up Coins',
            actionRoute: activeShortfall ? `/wallet/topup?returnTo=${encodeURIComponent(activeShortfall.returnTo)}` : '/wallet/topup',
          }
        : { actionLabel: hi ? 'वॉलेट खोलें' : 'Open Wallet', actionRoute: '/wallet' }),
    ...(ctx.referral.enabled
      ? { secondaryActionLabel: hi ? 'रेफ़रल की शर्तें' : 'Referral terms', secondaryActionRoute: '/wallet/referral' }
      : {}),
    ...(refShare.code ? { copyText: refShare.code, copyLabel: hi ? 'कोड कॉपी करें' : 'Copy code' } : {}),
    ...(refShare.shareText ? { shareText: refShare.shareText, shareLabel: hi ? 'लिंक साझा करें' : 'Share invite' } : {}),
  };
}

export function buildShortfallEvent(
  intent: PetCoinShortfallIntent,
  ctx: PetContextDto | null,
  settings: PetConfig,
  now = Date.now(),
): PetMicroEvent {
  const isReward = intent.kind === 'reward';
  const balance = ctx
    ? (isReward || intent.earnedOnly ? ctx.wallet.earnedCoins : ctx.wallet.availableCoins)
    : intent.availableCoins;
  const need = Math.max(1, intent.verifiedPriceCoins - balance);
  const titleEn = intent.titleEn;
  const titleHi = intent.titleHi || intent.titleEn;
  const packs =
    ctx?.commerce?.packs ??
    (ctx?.wallet.cheapestPack ? [{ ...ctx.wallet.cheapestPack, badgeEn: null, badgeHi: null, coinsPerRupee: 0 }] : []);
  const coverPack = packs.find((p) => p.coins + p.bonusCoins >= need) ?? packs[0];
  const isMinorBlocked = !canMinorTopUp(ctx);
  const isEarnedOnly = Boolean(intent.earnedOnly);
  const canTopUp = !isReward && !isEarnedOnly && !isMinorBlocked && Boolean(ctx?.wallet.topUpEnabled);
  const rule = ruleById(settings, 'coin_shortfall_detected');

  const packEn =
    canTopUp && coverPack
      ? ` Recommended pack: ${coverPack.coins}${coverPack.bonusCoins > 0 ? `+${coverPack.bonusCoins}` : ''} Coins for ${formatRupees(coverPack.pricePaise)}.`
      : '';
  const packHi =
    canTopUp && coverPack
      ? ` उपयुक्त पैक: ${formatRupees(coverPack.pricePaise)} में ${coverPack.coins}${coverPack.bonusCoins > 0 ? `+${coverPack.bonusCoins}` : ''} कॉइन।`
      : '';
  const freeEn = ctx?.dailyRewards?.dailyClaimable ? ` You can also claim +${ctx.dailyRewards.nextDailyCoins} Coins via daily check-in.` : '';
  const freeHi = ctx?.dailyRewards?.dailyClaimable ? ` आज के चेक-इन से +${ctx.dailyRewards.nextDailyCoins} मुफ़्त कॉइन भी ले सकते हैं।` : '';

  const fallbackEn = isReward || isMinorBlocked || isEarnedOnly
    ? `"${titleEn}" requires ${intent.verifiedPriceCoins} Earned Coins and your earned balance is ${balance} Coins (${need} short). Earn more through daily check-ins, eligible referrals or contest wins.${freeEn}`
    : `"${titleEn}" requires ${intent.verifiedPriceCoins} Coins; your balance is ${balance} Coins (${need} short).${packEn}${freeEn}`;
  const fallbackHi = isReward || isMinorBlocked || isEarnedOnly
    ? `"${titleHi}" के लिए ${intent.verifiedPriceCoins} अर्जित कॉइन चाहिए; आपके पास ${balance} अर्जित कॉइन हैं (${need} कम)। दैनिक चेक-इन, पात्र रेफ़रल या प्रतियोगिता जीत से अर्जित कॉइन कमाएँ।${freeHi}`
    : `"${titleHi}" के लिए ${intent.verifiedPriceCoins} कॉइन चाहिए; अभी ${balance} कॉइन हैं (${need} कम)।${packHi}${freeHi}`;

  const { messageEn, messageHi } = resolveRuleCopy(
    rule,
    fallbackEn,
    fallbackHi,
    { shortfall: need, title: titleEn },
    { preferComputedUnlessCustomized: true },
  );

  return {
    id: `shortfall:${intent.kind}:${intent.slugOrId}:${now}`,
    ruleId: 'coin_shortfall_detected',
    priority: rule?.priority ?? 36,
    dedupeKey: `shortfall:${intent.kind}:${intent.slugOrId}:${need}`,
    createdAt: now,
    expiresAt: now + 3 * 60_000,
    animation: rule?.animation ?? 'Thinking',
    explicitUserIntent: true,
    actionId: canTopUp ? 'SHOW_TOPUP_OPTIONS' : 'OPEN_WALLET',
    messageEn,
    messageHi,
    ...(canTopUp
      ? {
          actionLabelEn: 'Top Up Coins',
          actionLabelHi: 'टॉप-अप करें',
          actionRoute: `/wallet/topup?returnTo=${encodeURIComponent(intent.returnTo)}`,
          secondaryActionLabelEn: ctx?.referral.enabled ? 'Free Coins / Referral' : 'Wallet',
          secondaryActionLabelHi: ctx?.referral.enabled ? 'मुफ़्त कॉइन / रेफ़रल' : 'वॉलेट',
          secondaryActionRoute: ctx?.referral.enabled ? '/wallet/referral' : '/wallet',
        }
      : {
          actionLabelEn: ctx?.referral.enabled ? 'Referral & Earn' : 'Open Wallet',
          actionLabelHi: ctx?.referral.enabled ? 'रेफ़रल से कमाएँ' : 'वॉलेट खोलें',
          actionRoute: ctx?.referral.enabled ? '/wallet/referral' : '/wallet',
        }),
    trackClickEvent: canTopUp ? 'topup_clicked' : 'referral_clicked',
  };
}

export function buildPaymentFailureEvent(intent: PetPaymentFailureIntent, now = Date.now()): PetMicroEvent {
  return {
    id: `payfail:${intent.orderId ?? now}`,
    ruleId: 'payment_failed',
    priority: 37,
    dedupeKey: `payfail:${intent.orderId ?? 'latest'}`,
    createdAt: now,
    expiresAt: now + 4 * 60_000,
    animation: 'Thinking',
    explicitUserIntent: true,
    actionId: 'RESUME_CHECKOUT',
    messageEn: `Payment could not be confirmed (${intent.message}). Your coins were not debited twice — check Orders to verify or retry safely.`,
    messageHi: `भुगतान की पुष्टि नहीं हो सकी (${intent.message})। ऑर्डर पेज पर स्थिति जाँचें या सुरक्षित पुनः प्रयास करें।`,
    actionLabelEn: intent.orderId ? 'View Order' : 'Open Orders',
    actionLabelHi: intent.orderId ? 'ऑर्डर देखें' : 'ऑर्डर सूची',
    actionRoute: intent.orderId ? `/orders/${intent.orderId}` : '/orders',
    secondaryActionLabelEn: 'Get Support',
    secondaryActionLabelHi: 'सहायता लें',
    secondaryActionRoute: '/support/new',
  };
}

export function buildPaymentSuccessEvent(intent: PetPaymentSuccessIntent, now = Date.now()): PetMicroEvent {
  return {
    id: `paysuccess:${intent.orderId}`,
    ruleId: 'payment_succeeded',
    priority: 35,
    dedupeKey: `paysuccess:${intent.orderId}`,
    createdAt: now,
    expiresAt: now + 2 * 60_000,
    animation: 'Celebration',
    explicitUserIntent: true,
    actionId: 'OPEN_WALLET',
    messageEn: `Payment verified! ${intent.coinsAdded > 0 ? `${intent.coinsAdded} Coins have been` : 'Coins were'} credited to your Purchased Wallet balance.`,
    messageHi: `भुगतान सफल! ${intent.coinsAdded > 0 ? `${intent.coinsAdded} कॉइन आपके` : 'कॉइन आपके'} वॉलेट में जुड़ गए हैं।`,
    actionLabelEn: 'View Wallet',
    actionLabelHi: 'वॉलेट देखें',
    actionRoute: '/wallet',
  };
}

export function deriveContextEvents(
  ctx: PetContextDto,
  settings: PetConfig,
  lastSeenUnreadIds: Set<string>,
  prevContext: PetContextDto | null,
  now = Date.now(),
  profile?: PetBehaviorProfile,
  currentRoute = '/home',
): PetMicroEvent[] {
  const events: PetMicroEvent[] = [];

  // 1. New unread notifications (keeps companion grounded at bottom dock; never marks read).
  if (settings.notificationsEnabled && ctx.notifications.unreadCount > 0) {
    const fresh = ctx.notifications.recentUnread.find((n) => !lastSeenUnreadIds.has(n.id));
    const rule = ruleById(settings, 'notification_arrived');
    if (fresh && (!rule || rule.enabled)) {
      const title = fresh.titleEn;
      const titleHi = fresh.titleHi || fresh.titleEn;
      const fallbackEn =
        ctx.notifications.unreadCount > 1
          ? `${ctx.notifications.unreadCount} new notifications — latest: ${title}`
          : renderPetTemplate(settings.customStrings.notificationEn, { title, count: ctx.notifications.unreadCount });
      const fallbackHi =
        ctx.notifications.unreadCount > 1
          ? `${ctx.notifications.unreadCount} नई सूचनाएँ — ताज़ा: ${titleHi}`
          : renderPetTemplate(settings.customStrings.notificationHi, { title: titleHi, count: ctx.notifications.unreadCount });
      const { messageEn, messageHi } = resolveRuleCopy(
        rule,
        fallbackEn,
        fallbackHi,
        { title, count: ctx.notifications.unreadCount },
        { preferComputedUnlessCustomized: ctx.notifications.unreadCount > 1 },
      );
      events.push({
        id: `notif:${fresh.id}`,
        ruleId: 'notification_arrived',
        priority: rule?.priority ?? 24,
        dedupeKey: `notif:${fresh.id}`,
        createdAt: now,
        expiresAt: now + 3 * 60_000,
        animation: rule?.animation ?? 'Idle_and_Blinking',
        messageEn,
        messageHi,
        actionLabelEn: 'View',
        actionLabelHi: 'देखें',
        actionRoute: fresh.link || '/notifications',
        targetBell: false,
      });
    }
  }

  // 2. Urgent/Approaching registered competition (<= 90 minutes before start).
  const imminent = ctx.competitions.upcomingRegistered.find((c) => c.minutesUntilStart <= 90);
  if (imminent) {
    const urgent = imminent.minutesUntilStart <= 20;
    const rule = ruleById(settings, urgent ? 'competition_urgent' : 'competition_approaching');
    if (!rule || rule.enabled) {
      const titleHi = imminent.titleHi || imminent.titleEn;
      const { messageEn, messageHi } = resolveRuleCopy(
        rule,
        `${imminent.titleEn} starts in ${imminent.minutesUntilStart} min. Review rules before joining.`,
        `${titleHi} ${imminent.minutesUntilStart} मिनट में शुरू होने वाला है।`,
        { title: imminent.titleEn, minutes: imminent.minutesUntilStart },
      );
      events.push({
        id: `comp:${imminent.slug}`,
        ruleId: urgent ? 'competition_urgent' : 'competition_approaching',
        priority: rule?.priority ?? (urgent ? 32 : 26),
        dedupeKey: `comp:${imminent.slug}:${urgent ? 'u' : 's'}`,
        createdAt: now,
        expiresAt: now + 5 * 60_000,
        animation: rule?.animation ?? 'Corner_Peeking',
        messageEn,
        messageHi:
          rule?.hi?.trim()
            ? renderPetTemplate(rule.hi, { title: titleHi, minutes: imminent.minutesUntilStart })
            : messageHi,
        actionLabelEn: 'Open contest',
        actionLabelHi: 'प्रतियोगिता देखें',
        actionRoute: `/tournament/${imminent.slug}`,
        dismissCategory: 'competition',
        trackClickEvent: 'contest_clicked',
        peekZone: 'lower-right',
      });
    }
  }

  // 3. Level-up / Daily goal / Personal best celebrations across refreshes.
  if (prevContext && settings.celebrate) {
    if (ctx.user.level > prevContext.user.level) {
      const rule = ruleById(settings, 'level_up');
      if (!rule || rule.enabled) {
        const customEn = renderPetTemplate(settings.customStrings.celebrateLevelEn, { level: ctx.user.level, xp: ctx.user.xp });
        const customHi = renderPetTemplate(settings.customStrings.celebrateLevelHi, { level: ctx.user.level, xp: ctx.user.xp });
        const { messageEn, messageHi } = resolveRuleCopy(
          rule,
          customEn,
          customHi,
          { level: ctx.user.level, xp: ctx.user.xp },
          { preferComputedUnlessCustomized: true },
        );
        events.push({
          id: `lvl:${ctx.user.level}`,
          ruleId: 'level_up',
          priority: rule?.priority ?? 30,
          dedupeKey: `lvl:${ctx.user.level}`,
          createdAt: now,
          expiresAt: now + 2 * 60_000,
          animation: rule?.animation ?? 'Celebration',
          messageEn,
          messageHi,
        });
      }
    } else if (ctx.user.goalCompletedToday && !prevContext.user.goalCompletedToday) {
      const rule = ruleById(settings, 'daily_goal_completed');
      if (!rule || rule.enabled) {
        const customEn = renderPetTemplate(settings.customStrings.celebrateGoalEn, { goal: ctx.user.dailyGoalQuestions });
        const customHi = renderPetTemplate(settings.customStrings.celebrateGoalHi, { goal: ctx.user.dailyGoalQuestions });
        const { messageEn, messageHi } = resolveRuleCopy(
          rule,
          customEn,
          customHi,
          { goal: ctx.user.dailyGoalQuestions },
          { preferComputedUnlessCustomized: true },
        );
        events.push({
          id: `goal:${now}`,
          ruleId: 'daily_goal_completed',
          priority: rule?.priority ?? 27,
          dedupeKey: `goal:${ctx.user.dailyGoalQuestions}:${ctx.user.answeredToday}`,
          createdAt: now,
          expiresAt: now + 2 * 60_000,
          animation: rule?.animation ?? 'Celebration',
          messageEn,
          messageHi,
        });
      }
    } else if (
      ctx.learning.testsCompleted > prevContext.learning.testsCompleted &&
      ctx.learning.isLatestPersonalBest &&
      ctx.learning.lastScorePercent !== null
    ) {
      const rule = ruleById(settings, 'personal_best');
      if (!rule || rule.enabled) {
        const customEn = renderPetTemplate(settings.customStrings.celebrateBestEn, { percent: ctx.learning.lastScorePercent });
        const customHi = renderPetTemplate(settings.customStrings.celebrateBestHi, { percent: ctx.learning.lastScorePercent });
        const { messageEn, messageHi } = resolveRuleCopy(
          rule,
          customEn,
          customHi,
          { percent: ctx.learning.lastScorePercent },
          { preferComputedUnlessCustomized: true },
        );
        events.push({
          id: `best:${ctx.learning.testsCompleted}`,
          ruleId: 'personal_best',
          priority: rule?.priority ?? 28,
          dedupeKey: `best:${ctx.learning.testsCompleted}:${ctx.learning.lastScorePercent}`,
          createdAt: now,
          expiresAt: now + 2 * 60_000,
          animation: rule?.animation ?? 'Celebration',
          messageEn,
          messageHi,
        });
      }
    }
  }

  // 4. Unfinished attempt reminder (only on Home where Continue Learning belongs — never ambush Exam Hub/Compete/Wallet/Mistakes).
  const suppressUnfinishedPopup =
    currentRoute !== '/home' && currentRoute !== '/';
  if (!suppressUnfinishedPopup && settings.recommendations && ctx.learning.unfinishedAttempt) {
    const a = ctx.learning.unfinishedAttempt;
    const rule = ruleById(settings, 'unfinished_activity');
    if (!rule || rule.enabled) {
      const titleHi = a.titleHi || a.titleEn;
      const { messageEn, messageHi } = resolveRuleCopy(
        rule,
        `You have an unfinished test: ${a.titleEn} (${a.answered}/${a.total}).`,
        `आपका एक टेस्ट अधूरा है: ${titleHi} (${a.answered}/${a.total})।`,
        { title: a.titleEn },
      );
      events.push({
        id: `unfinished:${a.attemptId}`,
        ruleId: 'unfinished_activity',
        priority: rule?.priority ?? 18,
        dedupeKey: `unfinished:${a.attemptId}`,
        createdAt: now,
        expiresAt: now + 3 * 60_000,
        animation: rule?.animation ?? 'Corner_Peeking',
        messageEn,
        messageHi: rule?.hi?.trim() ? renderPetTemplate(rule.hi, { title: titleHi }) : messageHi,
        actionLabelEn: 'Continue test',
        actionLabelHi: 'टेस्ट जारी रखें',
        actionRoute: `/exam/${a.attemptId}`,
        peekZone: 'middle-right',
      });
    }
  }

  // Stop marketing/funnel nudges cleanly if recommendations or autonomy are disabled.
  if (!settings.recommendations || !settings.autonomyEnabled) {
    return events;
  }

  // 6. Active Ads & Event Ads Spotlight (exclude HERO_CAROUSEL & STORE_CAROUSEL so banners never double-fire).
  const adRule = ruleById(settings, 'ad_promoted');
  const activeAd = ctx.promotions?.ads?.find(
    (a) =>
      a.active !== false &&
      !profile?.clickedAdIds.includes(a.id) &&
      a.placement !== 'HERO_CAROUSEL' &&
      a.placement !== 'STORE_CAROUSEL',
  );
  if (
    activeAd &&
    (!adRule || adRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'ad_promoted', ruleCooldownMs(adRule, 1800), now))
  ) {
    const adRoute = adActionRoute(activeAd);
    const adTitleEn = activeAd.titleEn;
    const adTitleHi = activeAd.titleHi || activeAd.titleEn;
    const fallbackEn = `Spotlight event, ${ctx.user.firstName}: "${adTitleEn}"${activeAd.subtitleEn ? ` — ${activeAd.subtitleEn}` : ''}. Review the details and participation conditions.`;
    const fallbackHi = `${ctx.user.firstName}, विशेष इवेंट देखें: "${adTitleHi}"${activeAd.subtitleHi ? ` — ${activeAd.subtitleHi}` : ''}। विवरण और भागीदारी की शर्तें देखें।`;
    const { messageEn, messageHi } = resolveRuleCopy(
      adRule,
      fallbackEn,
      fallbackHi,
      { title: adTitleEn },
    );
    events.push({
      id: `ad:${activeAd.id}`,
      ruleId: 'ad_promoted',
      priority: adRule?.priority ?? 19,
      dedupeKey: `ad:${activeAd.id}`,
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: adRule?.animation ?? (currentRoute === '/home' ? 'Pointing_Left' : 'Corner_Peeking'),
      messageEn,
      messageHi: adRule?.hi?.trim() ? renderPetTemplate(adRule.hi, { title: adTitleHi }) : messageHi,
      ...(adRoute
        ? {
            actionLabelEn: activeAd.ctaEn || 'View details',
            actionLabelHi: activeAd.ctaHi || 'अभी देखें',
            actionRoute: adRoute,
          }
        : {}),
      ...(currentRoute === '/home'
        ? { scrollAnchorId: activeAd.placement === 'EVENT_AD' ? 'home.event_ads' : 'home.banners' }
        : {}),
      dismissCategory: 'ad_promoted',
      trackClickEvent: 'ad_clicked',
      trackAdId: activeAd.id,
      peekZone: 'upper-right',
    });
  }

  // 7. Gradual coin & reward discovery (truthful earn paths + minor-safe).
  const coinStageRule = ruleById(settings, 'coin_stage_intro');
  if (
    ctx.wallet.enabled &&
    profile &&
    profile.coinStage < 3 &&
    (!coinStageRule || coinStageRule.enabled) &&
    !isCategoryCoolingDown(profile, 'coin_stage', ruleCooldownMs(coinStageRule, 600), now)
  ) {
    if (profile.coinStage === 0) {
      const defEn = `Hey ${ctx.user.firstName}, see those gold Coins? Earn Coins via daily check-ins, eligible referrals, and contest wins — check Coin Guide for how Purchased vs Earned Coins work.`;
      const defHi = `${ctx.user.firstName}, ऊपर सुनहरे कॉइन देख रहे हैं? दैनिक चेक-इन, पात्र रेफ़रल और प्रतियोगिता जीत से कॉइन मिलते हैं — नियम जानने के लिए कॉइन गाइड देखें।`;
      const { messageEn, messageHi } = resolveRuleCopy(coinStageRule, defEn, defHi, { message: defEn });
      events.push({
        id: 'coin:stage0',
        ruleId: 'coin_stage_intro',
        priority: coinStageRule?.priority ?? 15,
        dedupeKey: 'coin:stage0',
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: coinStageRule?.animation ?? 'Thinking',
        messageEn,
        messageHi: coinStageRule?.hi?.trim() ? renderPetTemplate(coinStageRule.hi, { message: defHi }) : messageHi,
        actionLabelEn: 'See Coin Guide',
        actionLabelHi: 'कॉइन गाइड देखें',
        actionRoute: '/wallet/guide',
        ...(ctx.referral.enabled
          ? {
              secondaryActionLabelEn: 'Referral Terms',
              secondaryActionLabelHi: 'रेफ़रल नियम',
              secondaryActionRoute: '/wallet/referral',
            }
          : {}),
        dismissCategory: 'coin_stage',
        trackClickEvent: 'coin_stage_advanced',
      });
    } else if (profile.coinStage === 1 && ctx.referral.enabled) {
      const defEn = `Explore referrals and review current qualifying actions, limits and reward eligibility before sharing code ${ctx.referral.code || ''}.`;
      const defHi = `कोड ${ctx.referral.code || ''} साझा करने से पहले रेफ़रल की लागू शर्तें, सीमाएँ और इनाम की पात्रता देखें।`;
      const { messageEn, messageHi } = resolveRuleCopy(coinStageRule, defEn, defHi, { message: defEn });
      events.push({
        id: 'coin:stage1',
        ruleId: 'coin_stage_intro',
        priority: coinStageRule?.priority ?? 15,
        dedupeKey: 'coin:stage1',
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: coinStageRule?.animation ?? 'Pointing_Left',
        messageEn,
        messageHi: coinStageRule?.hi?.trim() ? renderPetTemplate(coinStageRule.hi, { message: defHi }) : messageHi,
        actionLabelEn: 'Refer & Earn',
        actionLabelHi: 'रेफ़र और कमाएँ',
        actionRoute: '/wallet/referral',
        dismissCategory: 'coin_stage',
        trackClickEvent: 'referral_clicked',
      });
    } else if (profile.coinStage === 2) {
      const defEn = `${ctx.user.firstName}, Earned Coins (from daily check-ins, battle wins & referrals) can be redeemed in Rewards when eligible! Purchased Coins open paid contests.`;
      const defHi = `${ctx.user.firstName}, अर्जित कॉइन (दैनिक चेक-इन, जीत और रेफ़रल से) पात्र होने पर इनाम में रिडीम होते हैं! खरीदे कॉइन से पेड प्रतियोगिताएँ खुलती हैं।`;
      const { messageEn, messageHi } = resolveRuleCopy(coinStageRule, defEn, defHi, { message: defEn });
      events.push({
        id: 'coin:stage2',
        ruleId: 'coin_stage_intro',
        priority: coinStageRule?.priority ?? 15,
        dedupeKey: 'coin:stage2',
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: coinStageRule?.animation ?? 'Thinking',
        messageEn,
        messageHi: coinStageRule?.hi?.trim() ? renderPetTemplate(coinStageRule.hi, { message: defHi }) : messageHi,
        actionLabelEn: 'Explore Rewards',
        actionLabelHi: 'इनाम देखें',
        actionRoute: '/wallet/rewards',
        ...(ctx.wallet.topUpEnabled && canMinorTopUp(ctx)
          ? {
              secondaryActionLabelEn: 'Top Up Coins',
              secondaryActionLabelHi: 'टॉप-अप करें',
              secondaryActionRoute: '/wallet/topup',
            }
          : {}),
        dismissCategory: 'coin_stage',
        trackClickEvent: 'coin_stage_advanced',
      });
    }
  }

  // 8. Eligible Compete & 1v1 Duel invite (never recommends ineligible/unverified paid contests or minors into paid entry).
  const eligibleContest = getEligibleContests(ctx)[0];
  const duelRule = ruleById(settings, 'duel_invite');
  if (
    (eligibleContest || ctx.duels.enabled) &&
    (!duelRule || duelRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'duel_invite', ruleCooldownMs(duelRule, 1200), now))
  ) {
    if (eligibleContest) {
      const cTitleEn = eligibleContest.titleEn;
      const cTitleHi = eligibleContest.titleHi || eligibleContest.titleEn;
      const feeEn = eligibleContest.entryMode === 'FREE' ? 'Free entry' : `${eligibleContest.entryCoins} Coins entry`;
      const feeHi = eligibleContest.entryMode === 'FREE' ? 'मुफ़्त प्रवेश' : `${eligibleContest.entryCoins} कॉइन शुल्क`;
      const fallbackEn = `${ctx.user.firstName}, "${cTitleEn}" [${eligibleContest.format}] is open (${feeEn}, ${eligibleContest.questionCount} Qs). Review rules before joining.`;
      const fallbackHi = `${ctx.user.firstName}, "${cTitleHi}" [${eligibleContest.format}] खुला है (${feeHi}, ${eligibleContest.questionCount} प्रश्न)। जुड़ने से पहले नियम देखें।`;
      const { messageEn, messageHi } = resolveRuleCopy(
        duelRule,
        fallbackEn,
        fallbackHi,
        { title: cTitleEn },
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: `contest:invite:${eligibleContest.slug}`,
        ruleId: 'duel_invite',
        priority: duelRule?.priority ?? 17,
        dedupeKey: `contest:invite:${eligibleContest.slug}`,
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: duelRule?.animation ?? 'Pointing_Right',
        messageEn,
        messageHi,
        actionLabelEn: 'View Rules & Join',
        actionLabelHi: 'नियम देखें और जुड़ें',
        actionRoute: `/tournament/${eligibleContest.slug}`,
        ...(ctx.duels.enabled
          ? {
              secondaryActionLabelEn: 'Play 1v1 Battle',
              secondaryActionLabelHi: '1v1 खेलें',
              secondaryActionRoute: '/arena?tab=quiz_battle',
            }
          : {}),
        dismissCategory: 'duel_invite',
        trackClickEvent: 'contest_clicked',
      });
    } else if (ctx.duels.enabled) {
      const fallbackEn = `Challenge a peer in an Elo-rated 1v1 Battle (${ctx.duels.rating} rating · ${ctx.duels.tierName}) and climb the Leagues!`;
      const fallbackHi = `ईएलओ 1v1 मुकाबले में हिस्सा लें (${ctx.duels.rating} रेटिंग · ${ctx.duels.tierNameHi}) और लीग में ऊपर चढ़ें!`;
      const { messageEn, messageHi } = resolveRuleCopy(duelRule, fallbackEn, fallbackHi, {}, { preferComputedUnlessCustomized: true });
      events.push({
        id: 'duel:quick',
        ruleId: 'duel_invite',
        priority: duelRule?.priority ?? 17,
        dedupeKey: `duel:quick:${currentRoute}`,
        createdAt: now,
        expiresAt: now + 3 * 60_000,
        animation: duelRule?.animation ?? 'Pointing_Right',
        messageEn,
        messageHi,
        actionLabelEn: 'Start 1v1 Battle',
        actionLabelHi: '1v1 शुरू करें',
        actionRoute: '/arena?tab=quiz_battle',
        dismissCategory: 'duel_invite',
        trackClickEvent: 'duel_clicked',
      });
    }
  }

  // 9. Referral prompt when enabled after first activity (uses referrerSignupBonusCoins & /join?ref=).
  const refRule = ruleById(settings, 'referral_prompt');
  if (
    ctx.referral.enabled &&
    ctx.referral.totalFriends === 0 &&
    ctx.learning.testsCompleted >= 1 &&
    (!refRule || refRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'referral_prompt', ruleCooldownMs(refRule, 4 * 3600), now))
  ) {
    const enShare = buildReferralSharePayload(ctx, false);
    const referrerBonus = ctx.referral.referrerSignupBonusCoins;
    const bonusTextEn = referrerBonus > 0 ? ` Qualified invites award ${referrerBonus} Coins under active rules.` : '';
    const bonusTextHi = referrerBonus > 0 ? ` योग्य निमंत्रण पर लागू नियमों के तहत ${referrerBonus} कॉइन मिलते हैं।` : '';
    const fallbackEn =
      ctx.referral.termsSummaryEn ||
      `${ctx.user.firstName}, review the referral program and active eligibility terms before inviting friends.${bonusTextEn}`;
    const fallbackHi =
      ctx.referral.termsSummaryHi ||
      `${ctx.user.firstName}, दोस्तों को आमंत्रित करने से पहले रेफ़रल कार्यक्रम और लागू पात्रता शर्तें देखें।${bonusTextHi}`;
    const { messageEn, messageHi } = resolveRuleCopy(
      refRule,
      fallbackEn,
      fallbackHi,
      { code: ctx.referral.code || '', name: ctx.user.firstName },
      { preferComputedUnlessCustomized: !ctx.referral.code },
    );
    events.push({
      id: 'referral:nudge',
      ruleId: 'referral_prompt',
      priority: refRule?.priority ?? 15,
      dedupeKey: 'referral:nudge',
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: refRule?.animation ?? 'Pointing_Left',
      actionId: 'SHOW_REFERRAL_PROGRAM',
      messageEn,
      messageHi,
      actionLabelEn: 'Invite Friends',
      actionLabelHi: 'दोस्तों को बुलाएँ',
      actionRoute: '/wallet/referral',
      ...(enShare.code ? { copyText: enShare.code, copyLabelEn: 'Copy code', copyLabelHi: 'कोड कॉपी करें' } : {}),
      ...(enShare.shareText ? { shareText: enShare.shareText } : {}),
      dismissCategory: 'referral_prompt',
      trackClickEvent: 'referral_clicked',
    });
  }

  // 10. Inactive study streak recovery nudge (without hardcoded "5-min").
  const idleRule = ruleById(settings, 'idle_practice_nudge');
  if (
    ctx.learning.daysSinceLastActivity !== null &&
    ctx.learning.daysSinceLastActivity >= 2 &&
    (!idleRule || idleRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'idle_practice_nudge', ruleCooldownMs(idleRule, 6 * 3600), now))
  ) {
    const fallbackEn = `${ctx.user.firstName}, it’s been ${ctx.learning.daysSinceLastActivity} days! A focused practice test or 1v1 match helps build your momentum right back.`;
    const fallbackHi = `${ctx.user.firstName}, ${ctx.learning.daysSinceLastActivity} दिन हो गए! एक छोटा अभ्यास टेस्ट या 1v1 मुकाबला आपकी तैयारी की लय वापस लाता है।`;
    const { messageEn, messageHi } = resolveRuleCopy(idleRule, fallbackEn, fallbackHi, {
      name: ctx.user.firstName,
      days: ctx.learning.daysSinceLastActivity,
    }, { preferComputedUnlessCustomized: true });
    events.push({
      id: 'idle:practice',
      ruleId: 'idle_practice_nudge',
      priority: idleRule?.priority ?? 14,
      dedupeKey: `idle:${ctx.learning.daysSinceLastActivity}`,
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: idleRule?.animation ?? 'Corner_Peeking',
      messageEn,
      messageHi,
      actionLabelEn: 'Quick Practise',
      actionLabelHi: 'तुरंत अभ्यास',
      actionRoute: '/store',
      dismissCategory: 'idle_practice_nudge',
      peekZone: 'lower-right',
    });
  }

  // 11. Daily check-in free coin reward discovery.
  const dailyRule = ruleById(settings, 'daily_reward_hint');
  if (
    ctx.dailyRewards?.enabled &&
    ctx.dailyRewards.dailyClaimable &&
    ctx.dailyRewards.nextDailyCoins > 0 &&
    (!dailyRule || dailyRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'daily_reward_hint', ruleCooldownMs(dailyRule, 6 * 3600), now))
  ) {
    const { messageEn, messageHi } = resolveRuleCopy(
      dailyRule,
      `Your daily check-in reward (${ctx.dailyRewards.nextDailyCoins} Coins) is ready to claim!`,
      `आपका आज का दैनिक इनाम (${ctx.dailyRewards.nextDailyCoins} कॉइन) लेने के लिए तैयार है!`,
      { coins: ctx.dailyRewards.nextDailyCoins },
    );
    events.push({
      id: `daily:${ctx.dailyRewards.streakCount}`,
      ruleId: 'daily_reward_hint',
      priority: dailyRule?.priority ?? 20,
      dedupeKey: `daily:${ctx.dailyRewards.streakCount}:${ctx.dailyRewards.nextDailyCoins}`,
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: dailyRule?.animation ?? 'Celebration',
      messageEn,
      messageHi,
      actionLabelEn: 'Open Home',
      actionLabelHi: 'होम देखें',
      actionRoute: '/home',
      dismissCategory: 'daily_reward_hint',
    });
  }

  // 12. Pending / failed order recovery when inspecting wallet or orders.
  if (
    ctx.commerce?.pendingOrFailedOrder &&
    (currentRoute.startsWith('/wallet') || currentRoute.startsWith('/orders'))
  ) {
    const o = ctx.commerce.pendingOrFailedOrder;
    const isFailed = o.status === 'FAILED';
    const orderRule = ruleById(settings, isFailed ? 'payment_failed' : 'checkout_resumed');
    if (
      (!orderRule || orderRule.enabled) &&
      (!profile || !isCategoryCoolingDown(profile, 'checkout_resumed', ruleCooldownMs(orderRule, 600), now))
    ) {
      const fallbackEn = isFailed
        ? `Your payment for "${o.descriptionEn}" (${formatRupees(o.amountPaise)}) failed. Open the order to verify or safely retry.`
        : `Checkout for "${o.descriptionEn}" (${formatRupees(o.amountPaise)}) is awaiting payment completion.`;
      const fallbackHi = isFailed
        ? `"${o.descriptionEn}" (${formatRupees(o.amountPaise)}) का भुगतान विफल रहा। स्थिति जाँचने या पुनः प्रयास करने के लिए ऑर्डर खोलें।`
        : `"${o.descriptionEn}" (${formatRupees(o.amountPaise)}) का चेकआउट अभी लंबित है।`;
      const { messageEn, messageHi } = resolveRuleCopy(orderRule, fallbackEn, fallbackHi, {}, { preferComputedUnlessCustomized: true });
      events.push({
        id: `order:recover:${o.id}`,
        ruleId: isFailed ? 'payment_failed' : 'checkout_resumed',
        priority: orderRule?.priority ?? (isFailed ? 27 : 22),
        dedupeKey: `order:recover:${o.id}:${o.status}`,
        createdAt: now,
        expiresAt: now + 5 * 60_000,
        animation: orderRule?.animation ?? 'Thinking',
        actionId: 'RESUME_CHECKOUT',
        messageEn,
        messageHi,
        actionLabelEn: 'Open Order',
        actionLabelHi: 'ऑर्डर देखें',
        actionRoute: `/orders/${o.id}`,
        dismissCategory: 'checkout_resumed',
      });
    }
  }

  // 13. Server-authorized active growth campaigns (always gated by promotionDecision & frequency budget).
  const campRule = ruleById(settings, 'campaign_impression');
  if (!campRule || campRule.enabled) {
    for (const camp of ctx.promotionAuth?.campaigns ?? []) {
      if (camp.actionId === 'SHOW_TOPUP_OPTIONS' && !canMinorTopUp(ctx)) continue;
      if (camp.routes?.length && !camp.routes.some((r) => r === '*' || petRouteMatches(r, currentRoute))) continue;
      if (profile && isCategoryCoolingDown(profile, `camp:${camp.id}`, camp.cooldownSeconds * 1000, now)) {
        continue;
      }
      const varsEn = {
        name: ctx.user.firstName,
        coins: ctx.wallet.availableCoins,
        exam: ctx.user.examNames[0]?.en ?? '',
      };
      const varsHi = {
        name: ctx.user.firstName,
        coins: ctx.wallet.availableCoins,
        exam: ctx.user.examNames[0]?.hi || ctx.user.examNames[0]?.en || '',
      };
      events.push({
        id: `camp:${camp.id}`,
        ruleId: 'campaign_impression',
        priority: camp.priority,
        dedupeKey: `camp:${camp.id}`,
        createdAt: now,
        expiresAt: now + 6 * 60_000,
        animation: campRule?.animation ?? 'Pointing_Left',
        actionId: camp.actionId,
        campaignId: camp.id,
        messageEn: renderPetTemplate(camp.bodyEn, varsEn),
        messageHi: renderPetTemplate(camp.bodyHi, varsHi),
        ...(camp.actionRoute
          ? {
              actionLabelEn: camp.ctaLabelEn || 'Explore',
              actionLabelHi: camp.ctaLabelHi || 'देखें',
              actionRoute: camp.actionRoute,
            }
          : {}),
        dismissCategory: `camp:${camp.id}`,
        trackClickEvent: 'campaign_clicked',
      });
    }
  }

  return events;
}

/** Home-page-specific context events for enhanced PET intelligence. */
export function deriveHomePageContextEvents(
  ctx: PetContextDto,
  settings: PetConfig,
  profile: PetBehaviorProfile | null,
  now = Date.now(),
  currentRoute = '/home',
): PetMicroEvent[] {
  const events: PetMicroEvent[] = [];

  if (normalizePetRoute(currentRoute) !== '/home') return events;

  // 1. Hero Carousel spotlight (if active hero banners exist)
  const heroBanners = ctx.promotions?.ads?.filter((a) => a.placement === 'HERO_CAROUSEL' && a.active !== false) ?? [];
  const heroRule = ruleById(settings, 'hero_carousel_spotlight');
  if (
    heroBanners.length > 0 &&
    (!heroRule || heroRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'hero_carousel', ruleCooldownMs(heroRule, 600), now))
  ) {
    const banner = heroBanners[0];
    const titleEn = banner.titleEn;
    const titleHi = banner.titleHi || banner.titleEn;
    const adRoute = adActionRoute(banner);
    const { messageEn, messageHi } = resolveRuleCopy(
      heroRule,
      `Featured on Home: "${titleEn}". Tap the hero carousel to explore!`,
      `होम पर विशेष: "${titleHi}"। हीरो कैरोसेल टैप करके देखें!`,
      { title: titleEn },
    );
    events.push({
      id: `hero:${banner.id}`,
      ruleId: 'hero_carousel_spotlight',
      priority: heroRule?.priority ?? 22,
      dedupeKey: `hero:${banner.id}`,
      createdAt: now,
      expiresAt: now + 5 * 60_000,
      animation: heroRule?.animation ?? 'Pointing_Left',
      messageEn,
      messageHi: heroRule?.hi?.trim() ? renderPetTemplate(heroRule.hi, { title: titleHi }) : messageHi,
      actionLabelEn: banner.ctaEn || 'View Details',
      actionLabelHi: banner.ctaHi || 'विवरण देखें',
      actionRoute: adRoute ?? '/home',
      scrollAnchorId: 'home.hero_carousel',
      dismissCategory: 'hero_carousel',
      trackClickEvent: 'hero_carousel_clicked',
      peekZone: 'upper-right',
    });
  }

  // 2. Wallet strip guidance (balance + daily claim)
  const walletRule = ruleById(settings, 'wallet_strip_guidance');
  if (
    ctx.wallet.enabled &&
    (!walletRule || walletRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'wallet_strip', ruleCooldownMs(walletRule, 600), now))
  ) {
    const balance = ctx.wallet.availableCoins;
    const earned = ctx.wallet.earnedCoins;
    const canClaimDaily = ctx.dailyRewards?.dailyClaimable && (ctx.dailyRewards?.nextDailyCoins ?? 0) > 0;
    const canRedeem = ctx.wallet.withdrawableCoins > 0 && ctx.wallet.redemptionsEnabled;

    let fallbackEn = `${ctx.user.firstName}, wallet: ${balance} Coins (${earned} earned).`;
    let fallbackHi = `${ctx.user.firstName}, वॉलेट: ${balance} कॉइन (${earned} अर्जित)।`;

    if (canClaimDaily) {
      fallbackEn += ` Daily check-in (+${ctx.dailyRewards?.nextDailyCoins ?? 0} Coins) ready!`;
      fallbackHi += ` आज का चेक-इन (+${ctx.dailyRewards?.nextDailyCoins ?? 0} कॉइन) तैयार!`;
    }
    if (canRedeem) {
      fallbackEn += ` ${ctx.wallet.withdrawableCoins} Coins ready to redeem!`;
      fallbackHi += ` ${ctx.wallet.withdrawableCoins} कॉइन इनाम के लिए तैयार!`;
    }

    const { messageEn, messageHi } = resolveRuleCopy(walletRule, fallbackEn, fallbackHi, {}, { preferComputedUnlessCustomized: true });
    events.push({
      id: `wallet:strip:${now}`,
      ruleId: 'wallet_strip_guidance',
      priority: walletRule?.priority ?? 18,
      dedupeKey: `wallet:strip:${ctx.dailyRewards?.streakCount ?? 0}:${balance}`,
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: walletRule?.animation ?? 'Thinking',
      messageEn,
      messageHi,
      actionLabelEn: 'Open Wallet',
      actionLabelHi: 'वॉलेट खोलें',
      actionRoute: '/wallet',
      secondaryActionLabelEn: 'Rewards',
      secondaryActionLabelHi: 'पुरस्कार',
      secondaryActionRoute: '/wallet/rewards',
      scrollAnchorId: 'home.wallet_strip',
      dismissCategory: 'wallet_strip',
      trackClickEvent: 'wallet_strip_clicked',
      peekZone: 'middle-right',
    });
  }

  // 3. Quick Actions smart guidance (based on verified user state & eligibility)
  const quickRule = ruleById(settings, 'quick_actions_smart');
  if (
    settings.recommendations &&
    settings.autonomyEnabled &&
    (!quickRule || quickRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'quick_actions', ruleCooldownMs(quickRule, 300), now))
  ) {
    let fallbackEn = '';
    let fallbackHi = '';
    let actionRoute = '/store';
    let actionLabelEn = 'Start Practice';
    let actionLabelHi = 'अभ्यास शुरू करें';

    const eligibleContest = getEligibleContests(ctx)[0];

    if (ctx.learning.unfinishedAttempt) {
      const a = ctx.learning.unfinishedAttempt;
      fallbackEn = `You have an unfinished test "${a.titleEn}" (${a.answered}/${a.total}).`;
      fallbackHi = `आपका टेस्ट "${a.titleHi || a.titleEn}" अधूरा है (${a.answered}/${a.total})।`;
      actionRoute = `/exam/${a.attemptId}`;
      actionLabelEn = 'Continue Test';
      actionLabelHi = 'टेस्ट जारी रखें';
    } else if (!ctx.user.goalCompletedToday) {
      const rem = Math.max(1, ctx.user.dailyGoalQuestions - ctx.user.answeredToday);
      const hasAcc = ctx.learning.testsCompleted > 0 || ctx.user.answeredToday > 0;
      fallbackEn = hasAcc
        ? `Answer ${rem} more to finish today's goal (${ctx.learning.averageAccuracy}% accuracy).`
        : `Answer ${rem} quick question(s) to start your daily study goal.`;
      fallbackHi = hasAcc
        ? `आज ${rem} और प्रश्न हल करके लक्ष्य पूरा करें (${ctx.learning.averageAccuracy}% सटीकता)।`
        : `अपना दैनिक लक्ष्य शुरू करने के लिए ${rem} आसान प्रश्न हल करें।`;
      actionRoute = '/practice';
      actionLabelEn = 'Practice Now';
      actionLabelHi = 'अभी अभ्यास करें';
    } else if (ctx.competitions.upcomingRegistered.length > 0) {
      const c = ctx.competitions.upcomingRegistered[0];
      fallbackEn = `Registered: "${c.titleEn}" starts in ${c.minutesUntilStart} min.`;
      fallbackHi = `पंजीकृत: "${c.titleHi || c.titleEn}" ${c.minutesUntilStart} मिनट में शुरू।`;
      actionRoute = `/tournament/${c.slug}`;
      actionLabelEn = 'View Contest';
      actionLabelHi = 'प्रतियोगिता देखें';
    } else if (eligibleContest) {
      fallbackEn = `Featured: "${eligibleContest.titleEn}" [${eligibleContest.format}] is open.`;
      fallbackHi = `प्रमुख: "${eligibleContest.titleHi || eligibleContest.titleEn}" [${eligibleContest.format}] खुला है।`;
      actionRoute = `/tournament/${eligibleContest.slug}`;
      actionLabelEn = 'View Rules';
      actionLabelHi = 'नियम देखें';
    } else if (ctx.duels.enabled) {
      fallbackEn = `Play a quick 1v1 Battle (${ctx.duels.rating} rating) and climb leagues!`;
      fallbackHi = `तेज़ 1v1 मुकाबला खेलें (${ctx.duels.rating} रेटिंग) और लीग चढ़ें!`;
      actionRoute = '/arena?tab=quiz_battle';
      actionLabelEn = 'Play 1v1';
      actionLabelHi = '1v1 खेलें';
    } else if (ctx.learning.mistakesCount > 0) {
      fallbackEn = `${ctx.learning.mistakesCount} missed questions ready for review.`;
      fallbackHi = `${ctx.learning.mistakesCount} गलत प्रश्न समीक्षा के लिए तैयार।`;
      actionRoute = '/mistakes';
      actionLabelEn = 'Fix Mistakes';
      actionLabelHi = 'गलतियाँ देखें';
    } else if (ctx.learning.testsCompleted === 0) {
      fallbackEn = 'Start with a free preview mock in Practice!';
      fallbackHi = 'मुफ़्त झलक टेस्ट से शुरुआत करें!';
      actionRoute = '/store';
      actionLabelEn = 'Free Test';
      actionLabelHi = 'मुफ़्त टेस्ट';
    }

    if (fallbackEn) {
      const { messageEn, messageHi } = resolveRuleCopy(quickRule, fallbackEn, fallbackHi, {}, { preferComputedUnlessCustomized: true });
      events.push({
        id: `quick:smart:${now}`,
        ruleId: 'quick_actions_smart',
        priority: quickRule?.priority ?? 16,
        dedupeKey: `quick:smart:${ctx.learning.testsCompleted}:${ctx.user.goalCompletedToday}`,
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: quickRule?.animation ?? 'Pointing_Right',
        messageEn,
        messageHi,
        actionLabelEn,
        actionLabelHi,
        actionRoute,
        secondaryActionLabelEn: 'All Practice',
        secondaryActionLabelHi: 'सभी अभ्यास',
        secondaryActionRoute: '/store',
        scrollAnchorId: 'home.quick_actions',
        dismissCategory: 'quick_actions',
        trackClickEvent: 'quick_action_clicked',
        peekZone: 'middle-left',
      });
    }
  }

  // 4. Continue Learning card guidance
  const continueRule = ruleById(settings, 'continue_learning_guidance');
  if (
    (ctx.learning.unfinishedAttempt || ctx.learning.enrolledSeries) &&
    (!continueRule || continueRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'continue_learning', ruleCooldownMs(continueRule, 600), now))
  ) {
    if (ctx.learning.unfinishedAttempt) {
      const a = ctx.learning.unfinishedAttempt;
      const pct = a.total ? Math.round((a.answered / a.total) * 100) : 0;
      const { messageEn, messageHi } = resolveRuleCopy(
        continueRule,
        `Continue "${a.titleEn}" (${a.answered}/${a.total} · ${pct}%).`,
        `"${a.titleHi || a.titleEn}" जारी रखें (${a.answered}/${a.total} · ${pct}%)।`,
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: `continue:attempt:${a.attemptId}`,
        ruleId: 'continue_learning_guidance',
        priority: continueRule?.priority ?? 20,
        dedupeKey: `continue:attempt:${a.attemptId}`,
        createdAt: now,
        expiresAt: now + 3 * 60_000,
        animation: continueRule?.animation ?? 'Corner_Peeking',
        messageEn,
        messageHi,
        actionLabelEn: 'Continue Test',
        actionLabelHi: 'टेस्ट जारी रखें',
        actionRoute: `/exam/${a.attemptId}`,
        scrollAnchorId: 'home.continue_card',
        dismissCategory: 'continue_learning',
        trackClickEvent: 'continue_clicked',
        peekZone: 'middle-left',
      });
    } else if (ctx.learning.enrolledSeries) {
      const s = ctx.learning.enrolledSeries;
      const rem = Math.max(0, s.totalTests - s.completedTests);
      const { messageEn, messageHi } = resolveRuleCopy(
        continueRule,
        `Series "${s.titleEn}" — ${rem} test(s) left.`,
        `सीरीज़ "${s.titleHi || s.titleEn}" — ${rem} टेस्ट बाकी।`,
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: `continue:series:${s.slug}`,
        ruleId: 'continue_learning_guidance',
        priority: continueRule?.priority ?? 19,
        dedupeKey: `continue:series:${s.slug}`,
        createdAt: now,
        expiresAt: now + 3 * 60_000,
        animation: continueRule?.animation ?? 'Corner_Peeking',
        messageEn,
        messageHi,
        actionLabelEn: 'Open Series',
        actionLabelHi: 'सीरीज़ खोलें',
        actionRoute: `/series/${s.slug}`,
        scrollAnchorId: 'home.continue_card',
        dismissCategory: 'continue_learning',
        trackClickEvent: 'continue_clicked',
        peekZone: 'middle-left',
      });
    }
  }

  // 5. Tournament rail spotlight (strictly eligible contests only!)
  const eligibleRailContests = getEligibleContests(ctx);
  const railRule = ruleById(settings, 'tournament_rail_spotlight');
  if (
    eligibleRailContests.length > 0 &&
    (!railRule || railRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'tournament_rail', ruleCooldownMs(railRule, 900), now))
  ) {
    const linesEn: string[] = [];
    const linesHi: string[] = [];
    eligibleRailContests.slice(0, 3).forEach((c, i) => {
      const feeEn = c.entryMode === 'FREE' ? 'Free' : `${c.entryCoins} Coins`;
      const feeHi = c.entryMode === 'FREE' ? 'मुफ़्त' : `${c.entryCoins} कॉइन`;
      linesEn.push(`${i + 1}. "${c.titleEn}" [${c.format}] · ${feeEn}`);
      linesHi.push(`${i + 1}. "${c.titleHi || c.titleEn}" [${c.format}] · ${feeHi}`);
    });
    const { messageEn, messageHi } = resolveRuleCopy(
      railRule,
      `Eligible contests:\n${linesEn.join('\n')}`,
      `पात्र प्रतियोगिताएँ:\n${linesHi.join('\n')}`,
      {},
      { preferComputedUnlessCustomized: true },
    );
    events.push({
      id: `tournaments:rail:${now}`,
      ruleId: 'tournament_rail_spotlight',
      priority: railRule?.priority ?? 24,
      dedupeKey: `tournaments:rail:${eligibleRailContests[0].slug}`,
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: railRule?.animation ?? 'Pointing_Left',
      messageEn,
      messageHi,
      actionLabelEn: 'All Contests',
      actionLabelHi: 'सभी प्रतियोगिताएँ',
      actionRoute: '/arena',
      ...(ctx.duels.enabled
        ? {
            secondaryActionLabelEn: '1v1 Battle',
            secondaryActionLabelHi: '1v1 मुकाबला',
            secondaryActionRoute: '/arena?tab=quiz_battle',
          }
        : {}),
      scrollAnchorId: 'home.tournaments',
      dismissCategory: 'tournament_rail',
      trackClickEvent: 'tournament_rail_clicked',
      peekZone: 'lower-right',
    });
  }

  // 6. Exam grid guidance
  const examRule = ruleById(settings, 'exam_grid_guidance');
  if (
    ctx.user.examNames.length > 0 &&
    (!examRule || examRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'exam_grid', ruleCooldownMs(examRule, 900), now))
  ) {
    const examsEn = ctx.user.examNames.map((e) => e.en).join(', ');
    const examsHi = ctx.user.examNames.map((e) => e.hi || e.en).join(', ');
    const { messageEn, messageHi } = resolveRuleCopy(
      examRule,
      `Your exams: ${examsEn}. Browse their test series in Practice.`,
      `आपकी परीक्षाएँ: ${examsHi}। अभ्यास में इनकी सीरीज़ देखें।`,
      {},
      { preferComputedUnlessCustomized: true },
    );
    events.push({
      id: `exams:grid:${now}`,
      ruleId: 'exam_grid_guidance',
      priority: examRule?.priority ?? 14,
      dedupeKey: `exams:grid:${ctx.user.examNames[0].en}`,
      createdAt: now,
      expiresAt: now + 5 * 60_000,
      animation: examRule?.animation ?? 'Pointing_Left',
      messageEn,
      messageHi,
      actionLabelEn: 'Open Practice',
      actionLabelHi: 'अभ्यास खोलें',
      actionRoute: '/store',
      scrollAnchorId: 'home.exams',
      dismissCategory: 'exam_grid',
      trackClickEvent: 'exam_grid_clicked',
      peekZone: 'lower-right',
    });
  }

  // 7. Daily Missions guidance
  const missionsRule = ruleById(settings, 'daily_missions_guidance');
  if (
    ctx.learning.missions?.length &&
    (!missionsRule || missionsRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'daily_missions', ruleCooldownMs(missionsRule, 600), now))
  ) {
    const pending = ctx.learning.missions.filter((m) => !m.done);
    if (pending.length > 0) {
      const next = pending[0];
      const pct = next.target > 1 ? Math.round((next.progress / next.target) * 100) : 0;
      const { messageEn, messageHi } = resolveRuleCopy(
        missionsRule,
        `Daily mission: "${next.titleEn}" (${next.progress}/${next.target} · ${pct}%) — ${next.xp} XP.`,
        `दैनिक मिशन: "${next.titleHi || next.titleEn}" (${next.progress}/${next.target} · ${pct}%) — ${next.xp} XP।`,
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: `missions:daily:${next.id}`,
        ruleId: 'daily_missions_guidance',
        priority: missionsRule?.priority ?? 15,
        dedupeKey: `missions:daily:${next.id}:${next.progress}`,
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: missionsRule?.animation ?? 'Thinking',
        messageEn,
        messageHi,
        actionLabelEn: 'View Missions',
        actionLabelHi: 'मिशन देखें',
        actionRoute: '/home',
        scrollAnchorId: 'home.missions',
        dismissCategory: 'daily_missions',
        trackClickEvent: 'missions_clicked',
        peekZone: 'middle-right',
      });
    }
  }

  // 8. Rewards card guidance
  const rewardsRule = ruleById(settings, 'rewards_card_guidance');
  if (
    ctx.dailyRewards?.enabled &&
    ctx.dailyRewards.dailyClaimable &&
    (!rewardsRule || rewardsRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'rewards_card', ruleCooldownMs(rewardsRule, 600), now))
  ) {
    const { messageEn, messageHi } = resolveRuleCopy(
      rewardsRule,
      `Daily check-in (+${ctx.dailyRewards.nextDailyCoins} Coins) ready! Streak: ${ctx.dailyRewards.streakCount}d.`,
      `आज का चेक-इन (+${ctx.dailyRewards.nextDailyCoins} कॉइन) तैयार! स्ट्रीक: ${ctx.dailyRewards.streakCount} दिन।`,
      {},
      { preferComputedUnlessCustomized: true },
    );
    events.push({
      id: `rewards:card:${ctx.dailyRewards.streakCount}`,
      ruleId: 'rewards_card_guidance',
      priority: rewardsRule?.priority ?? 21,
      dedupeKey: `rewards:card:${ctx.dailyRewards.streakCount}:${ctx.dailyRewards.nextDailyCoins}`,
      createdAt: now,
      expiresAt: now + 3 * 60_000,
      animation: rewardsRule?.animation ?? 'Celebration',
      messageEn,
      messageHi,
      actionLabelEn: 'Claim Now',
      actionLabelHi: 'अभी लें',
      actionRoute: '/home',
      scrollAnchorId: 'home.rewards',
      dismissCategory: 'rewards_card',
      trackClickEvent: 'rewards_card_clicked',
      peekZone: 'lower-right',
    });
  }

  // 9. Next Goal / Nearest Reward guidance (Earned vs Purchased coins enforced!)
  const goalRule = ruleById(settings, 'next_goal_guidance');
  if (
    ctx.wallet.enabled &&
    ctx.commerce?.nextReward &&
    (!goalRule || goalRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'next_goal', ruleCooldownMs(goalRule, 900), now))
  ) {
    const reward = ctx.commerce.nextReward;
    const { allowsPurchased, relevantBalance, need, canTopUp } = resolveRewardBalance(reward, ctx);
    if (need > 0) {
      const pct = reward.coinCost > 0 ? Math.min(100, Math.round((relevantBalance / reward.coinCost) * 100)) : 0;
      const coinTypeEn = allowsPurchased ? 'Coins' : 'Earned Coins';
      const coinTypeHi = allowsPurchased ? 'कॉइन' : 'अर्जित कॉइन';
      const { messageEn, messageHi } = resolveRuleCopy(
        goalRule,
        `Next reward: "${reward.titleEn}" (${reward.coinCost} ${coinTypeEn}) — need ${need} more (${pct}%).`,
        `अगला इनाम: "${reward.titleHi || reward.titleEn}" (${reward.coinCost} ${coinTypeHi}) — ${need} और चाहिए (${pct}%)।`,
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: `goal:next:${reward.id}`,
        ruleId: 'next_goal_guidance',
        priority: goalRule?.priority ?? 15,
        dedupeKey: `goal:next:${reward.id}:${need}:${allowsPurchased ? 'all' : 'earned'}`,
        createdAt: now,
        expiresAt: now + 5 * 60_000,
        animation: goalRule?.animation ?? 'Thinking',
        messageEn,
        messageHi,
        actionLabelEn: 'View Rewards',
        actionLabelHi: 'पुरस्कार देखें',
        actionRoute: '/wallet/rewards',
        ...(canTopUp
          ? {
              secondaryActionLabelEn: 'Top Up Coins',
              secondaryActionLabelHi: 'कॉइन टॉप-अप',
              secondaryActionRoute: '/wallet/topup',
            }
          : ctx.referral.enabled
            ? {
                secondaryActionLabelEn: 'Refer & Earn',
                secondaryActionLabelHi: 'रेफ़रल से कमाएँ',
                secondaryActionRoute: '/wallet/referral',
              }
            : {}),
        scrollAnchorId: 'home.goal',
        dismissCategory: 'next_goal',
        trackClickEvent: 'next_goal_clicked',
        peekZone: 'middle-right',
      });
    }
  }

  // 10. Referral card guidance (uses referrerSignupBonusCoins, pendingFriends, canClaimInviteCode, /join?ref=)
  const refCardRule = ruleById(settings, 'referral_card_guidance');
  if (
    ctx.referral.enabled &&
    (!refCardRule || refCardRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'referral_card', ruleCooldownMs(refCardRule, 1800), now))
  ) {
    const code = ctx.referral.code || '';
    const pending = ctx.referral.pendingFriends ?? 0;
    const bonus = ctx.referral.referrerSignupBonusCoins;
    const sharePayload = buildReferralSharePayload(ctx, false);

    if (ctx.referral.totalFriends === 0) {
      const claimHintEn = ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed ? ' You can also claim a friend’s invite code.' : '';
      const claimHintHi = ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed ? ' आप मित्र का इनवाइट कोड भी जोड़ सकते हैं।' : '';
      const pendingNoteEn = pending > 0 ? ` (${pending} pending)` : '';
      const pendingNoteHi = pending > 0 ? ` (${pending} लंबित)` : '';
      const bonusEn = bonus > 0 ? ` Qualified first invite earns ${bonus} Coins!` : ' Review referral rules before sharing.';
      const bonusHi = bonus > 0 ? ` योग्य पहले निमंत्रण पर ${bonus} कॉइन मिलेंगे!` : ' साझा करने से पहले नियम देखें।';
      const { messageEn, messageHi } = resolveRuleCopy(
        refCardRule,
        `Your referral code: ${code}${pendingNoteEn}.${bonusEn}${claimHintEn}`,
        `आपका रेफ़रल कोड: ${code}${pendingNoteHi}।${bonusHi}${claimHintHi}`,
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: 'referral:card:new',
        ruleId: 'referral_card_guidance',
        priority: refCardRule?.priority ?? 14,
        dedupeKey: `referral:card:new:${code}:${pending}`,
        createdAt: now,
        expiresAt: now + 5 * 60_000,
        animation: refCardRule?.animation ?? 'Pointing_Left',
        messageEn,
        messageHi,
        actionLabelEn: 'Referral Page',
        actionLabelHi: 'रेफ़रल पेज',
        actionRoute: '/wallet/referral',
        ...(code ? { copyText: code, copyLabelEn: 'Copy code', copyLabelHi: 'कोड कॉपी करें' } : {}),
        ...(sharePayload.shareText ? { shareText: sharePayload.shareText } : {}),
        scrollAnchorId: 'home.referral',
        dismissCategory: 'referral_card',
        trackClickEvent: 'referral_card_clicked',
        peekZone: 'middle-left',
      });
    } else {
      const { messageEn, messageHi } = resolveRuleCopy(
        refCardRule,
        `${ctx.referral.totalFriends} friend(s) invited, ${pending} pending.${ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed ? ' Invite code claim is still open.' : ''}`,
        `${ctx.referral.totalFriends} दोस्त आमंत्रित, ${pending} लंबित।${ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed ? ' आप इनवाइट कोड भी जोड़ सकते हैं।' : ''}`,
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: 'referral:card:active',
        ruleId: 'referral_card_guidance',
        priority: refCardRule?.priority ?? 14,
        dedupeKey: `referral:card:active:${ctx.referral.totalFriends}:${pending}`,
        createdAt: now,
        expiresAt: now + 5 * 60_000,
        animation: refCardRule?.animation ?? 'Pointing_Left',
        messageEn,
        messageHi,
        actionLabelEn: 'View Referral',
        actionLabelHi: 'रेफ़रल देखें',
        actionRoute: '/wallet/referral',
        ...(sharePayload.shareText ? { shareText: sharePayload.shareText } : {}),
        scrollAnchorId: 'home.referral',
        dismissCategory: 'referral_card',
        trackClickEvent: 'referral_card_clicked',
        peekZone: 'middle-left',
      });
    }
  }

  // 11. Smart welcome for brand-new users (truthful: Practice builds accuracy, never claims Practice earns Coins)
  const welcomeRule = ruleById(settings, 'smart_welcome');
  const isNew = ((ctx.user.accountAgeDays ?? 99) <= 1 || ctx.learning.testsCompleted === 0) && ctx.learning.testsCompleted === 0;
  if (
    isNew &&
    (!profile || profile.persona === 'newcomer') &&
    (!welcomeRule || welcomeRule.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'smart_welcome', ruleCooldownMs(welcomeRule, 300), now))
  ) {
    const { messageEn, messageHi } = resolveRuleCopy(
      welcomeRule,
      `Welcome ${ctx.user.firstName}! Try a free preview test in Practice to build speed and accuracy.`,
      `स्वागत है ${ctx.user.firstName}! गति और सटीकता बढ़ाने के लिए अभ्यास में एक मुफ़्त झलक टेस्ट आज़माएँ।`,
      { name: ctx.user.firstName },
      { preferComputedUnlessCustomized: true },
    );
    events.push({
      id: `welcome:smart:${now}`,
      ruleId: 'smart_welcome',
      priority: welcomeRule?.priority ?? 25,
      dedupeKey: `welcome:smart:${ctx.user.id}`,
      createdAt: now,
      expiresAt: now + 6 * 60_000,
      animation: welcomeRule?.animation ?? 'Greetings',
      messageEn,
      messageHi,
      actionLabelEn: 'Start Free Test',
      actionLabelHi: 'मुफ़्त टेस्ट शुरू करें',
      actionRoute: '/practice',
      scrollAnchorId: 'home.greeting',
      dismissCategory: 'smart_welcome',
      trackClickEvent: 'welcome_clicked',
      peekZone: 'upper-left',
    });
  }

  return events;
}

/** Explicitly requested discovery uses existing published banners, never ad rewards. */
export function buildAdvertisementAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  const ad = ctx?.promotions.ads.find((item) => item.active !== false && Boolean(adActionRoute(item)));
  if (!ad) return { text: hi ? 'अभी कोई उपलब्ध प्रचार नहीं मिला। बाद में फिर देखें।' : 'No available promotions were found. You can check again later.' };
  return {
    text: hi
      ? `प्रचार: ${ad.titleHi || ad.titleEn}${ad.subtitleHi ? ` — ${ad.subtitleHi}` : ''}। कीमत और पात्रता की शर्तें विवरण पेज पर देखें।`
      : `Promotion: ${ad.titleEn}${ad.subtitleEn ? ` — ${ad.subtitleEn}` : ''}. Review prices and eligibility on the details page.`,
    actionLabel: hi ? 'विवरण देखें' : 'View details',
    actionRoute: adActionRoute(ad),
  };
}

/** Home-page-specific: Hero Carousel spotlight event guidance. */
export function buildHeroCarouselAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (!ctx) {
    return {
      text: hi ? 'होम पेज पर विशेष आयोजनों के लिए हीरो कैरोसेल देखें।' : 'Check the hero carousel on Home for featured events.',
    };
  }

  const heroBanners = ctx.promotions?.ads?.filter((a) => a.placement === 'HERO_CAROUSEL' && a.active !== false) ?? [];
  if (!heroBanners.length) {
    return {
      text: hi
        ? 'हीरो कैरोसेल में अभी कोई विशेष आयोजन नहीं है। नियमित कैरोसेल और प्रतियोगिताएँ देखें।'
        : 'No featured events in the hero carousel right now. Browse the regular carousel and live contests.',
    };
  }

  const banner = heroBanners[0];
  const title = hi ? banner.titleHi || banner.titleEn : banner.titleEn;
  const subtitle = banner.subtitleEn ? (hi ? banner.subtitleHi || banner.subtitleEn : banner.subtitleEn) : '';
  const cta = banner.ctaEn ? (hi ? banner.ctaHi || banner.ctaEn : banner.ctaEn) : '';

  return {
    text: hi
      ? `हीरो कैरोसेल में: "${title}"${subtitle ? ` — ${subtitle}` : ''}${cta ? ` · ${cta}` : ''}। टैप करके विवरण देखें।`
      : `Hero carousel spotlight: "${title}"${subtitle ? ` — ${subtitle}` : ''}${cta ? ` · ${cta}` : ''}. Tap to view details.`,
    actionLabel: cta || (hi ? 'विवरण देखें' : 'View details'),
    actionRoute: adActionRoute(banner) ?? '/home',
    scrollAnchorId: 'home.hero_carousel',
  };
}

/** Home-page-specific: Wallet strip quick guidance. */
export function buildWalletStripAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (!ctx || !ctx.wallet.enabled) {
    return {
      text: hi ? 'वॉलेट सुविधा अभी उपलब्ध नहीं है।' : 'Wallet features are currently disabled.',
    };
  }

  const parts: string[] = [];
  const balance = ctx.wallet.availableCoins;
  const earned = ctx.wallet.earnedCoins;
  const canRedeem = ctx.wallet.withdrawableCoins > 0 && ctx.wallet.redemptionsEnabled;

  parts.push(
    hi
      ? `${ctx.user.firstName}, आपके पास ${balance} कॉइन हैं (अर्जित: ${earned})।`
      : `${ctx.user.firstName}, you have ${balance} Coins (earned: ${earned}).`,
  );

  if (ctx.dailyRewards?.dailyClaimable && ctx.dailyRewards.nextDailyCoins > 0) {
    parts.push(
      hi
        ? `आज का चेक-इन इनाम (+${ctx.dailyRewards.nextDailyCoins} कॉइन) लेने के लिए तैयार है!`
        : `Today's check-in reward (+${ctx.dailyRewards.nextDailyCoins} Coins) is ready to claim!`,
    );
  }

  if (canRedeem) {
    parts.push(
      hi ? `आपके पास ${ctx.wallet.withdrawableCoins} निकासी योग्य कॉइन हैं — पुरस्कार पेज देखें!` : `You have ${ctx.wallet.withdrawableCoins} withdrawable Coins — check Rewards!`,
    );
  }

  if (ctx.referral.enabled && ctx.referral.totalFriends === 0) {
    parts.push(hi ? 'अभी तक कोई रेफ़रल नहीं — कोड साझा करके मुफ़्त कॉइन कमाना शुरू करें।' : 'No referrals yet — start earning free Coins by sharing your code.');
  }

  const nextReward = ctx.commerce?.nextReward;
  if (nextReward) {
    const { allowsPurchased, need } = resolveRewardBalance(nextReward, ctx);
    if (need > 0) {
      parts.push(
        hi
          ? `अगला इनाम "${nextReward.titleHi || nextReward.titleEn}" के लिए ${need} ${allowsPurchased ? 'कॉइन' : 'अर्जित कॉइन'} और चाहिए।`
          : `Need ${need} more ${allowsPurchased ? 'Coins' : 'Earned Coins'} for the next reward "${nextReward.titleEn}".`,
      );
    } else if (nextReward.eligible !== false) {
      parts.push(hi ? 'अगला इनाम पात्र होने पर रिडीम के लिए तैयार है — पुरस्कार पेज खोलें!' : 'Next reward is ready — open Rewards!');
    }
  }

  return {
    text: parts.join('\n'),
    actionLabel: hi ? 'वॉलेट खोलें' : 'Open Wallet',
    actionRoute: '/wallet',
    secondaryActionLabel: hi ? 'पुरस्कार देखें' : 'View Rewards',
    secondaryActionRoute: '/wallet/rewards',
    scrollAnchorId: 'home.wallet_strip',
  };
}

/** Home-page-specific: Quick Actions guidance based on verified user state (no internal persona labels). */
export function buildQuickActionsAdvice(ctx: PetContextDto | null, hi: boolean, _profile?: PetBehaviorProfile): PetAdvice {
  if (!ctx) {
    return {
      text: hi ? 'मुख्य विकल्प ऊपर देखें: अभ्यास, प्रतियोगिता, 1v1 मुकाबला, गलतियाँ, परिणाम।' : 'Main shortcuts above: Practice, Compete, 1v1 Battle, Mistakes, Results.',
    };
  }

  const suggestions: string[] = [];
  const actions: { label: string; route: string }[] = [];
  const eligibleContest = getEligibleContests(ctx)[0];

  if (ctx.learning.unfinishedAttempt) {
    const a = ctx.learning.unfinishedAttempt;
    const title = hi ? a.titleHi || a.titleEn : a.titleEn;
    suggestions.push(hi ? `अधूरा टेस्ट "${title}" जारी रखें।` : `Continue unfinished test "${title}".`);
    actions.push({ label: hi ? 'टेस्ट जारी रखें' : 'Continue test', route: `/exam/${a.attemptId}` });
  } else if (!ctx.user.goalCompletedToday) {
    const rem = Math.max(1, ctx.user.dailyGoalQuestions - ctx.user.answeredToday);
    suggestions.push(hi ? `आज ${rem} प्रश्न और हल करके लक्ष्य पूरा करें।` : `Answer ${rem} more question(s) to finish today's goal.`);
    actions.push({
      label: hi ? 'अभ्यास शुरू करें' : 'Start Practice',
      route: ctx.commerce?.recommendedSeries?.[0] ? `/series/${ctx.commerce.recommendedSeries[0].slug}` : '/store',
    });
  } else if (ctx.competitions.upcomingRegistered.length > 0) {
    const c = ctx.competitions.upcomingRegistered[0];
    const title = hi ? c.titleHi || c.titleEn : c.titleEn;
    suggestions.push(hi ? `पंजीकृत प्रतियोगिता "${title}" जल्द शुरू हो रही है।` : `Registered contest "${title}" starts soon.`);
    actions.push({ label: hi ? 'प्रतियोगिता देखें' : 'View Contest', route: `/tournament/${c.slug}` });
  } else if (eligibleContest) {
    const title = hi ? eligibleContest.titleHi || eligibleContest.titleEn : eligibleContest.titleEn;
    suggestions.push(hi ? `पात्र प्रतियोगिता: "${title}" [${eligibleContest.format}] खुली है।` : `Eligible contest: "${title}" [${eligibleContest.format}] is open.`);
    actions.push({ label: hi ? 'नियम देखें' : 'View Rules', route: `/tournament/${eligibleContest.slug}` });
  } else if (ctx.duels.enabled) {
    suggestions.push(hi ? 'ईएलओ 1v1 मुकाबला खेलकर XP और रेटिंग बढ़ाएँ।' : 'Play an Elo-rated 1v1 Battle to build XP and rating.');
    actions.push({ label: hi ? '1v1 खेलें' : 'Play 1v1', route: '/arena?tab=quiz_battle' });
  } else if (ctx.learning.mistakesCount > 0) {
    suggestions.push(hi ? `${ctx.learning.mistakesCount} गलत प्रश्न समीक्षा के लिए तैयार हैं।` : `${ctx.learning.mistakesCount} missed questions ready for review.`);
    actions.push({ label: hi ? 'गलतियाँ देखें' : 'Fix Mistakes', route: '/mistakes' });
  } else if (ctx.learning.testsCompleted === 0) {
    suggestions.push(hi ? 'पहला टेस्ट हल करके शुरुआत करें — मुफ़्त झलक टेस्ट आज़माएँ।' : 'Start with your first test — try a free preview mock.');
    actions.push({ label: hi ? 'मुफ़्त टेस्ट' : 'Free Test', route: '/store' });
  } else {
    suggestions.push(hi ? 'अभ्यास जारी रखें या प्रतियोगिता देखें।' : 'Keep practicing or explore upcoming contests.');
    actions.push({ label: hi ? 'अभ्यास खोलें' : 'Open Practice', route: '/store' });
  }

  return {
    text: suggestions.join(' '),
    ...(actions[0] ? { actionLabel: actions[0].label, actionRoute: actions[0].route } : {}),
    ...(actions[1] ? { secondaryActionLabel: actions[1].label, secondaryActionRoute: actions[1].route } : {}),
    scrollAnchorId: 'home.quick_actions',
  };
}

/** Home-page-specific: Continue Learning card guidance. */
export function buildContinueLearningAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (!ctx || (!ctx.learning.unfinishedAttempt && !ctx.learning.enrolledSeries)) {
    return { text: hi ? 'कोई जारी टेस्ट या सीरीज़ नहीं।' : 'No in-progress test or series.' };
  }

  if (ctx.learning.unfinishedAttempt) {
    const a = ctx.learning.unfinishedAttempt;
    const title = hi ? a.titleHi || a.titleEn : a.titleEn;
    const pct = a.total ? Math.round((a.answered / a.total) * 100) : 0;
    return {
      text: hi
        ? `"${title}" — ${a.answered}/${a.total} प्रश्न (${pct}%)। जहाँ छोड़ा था, वहीं से जारी रखें।`
        : `"${title}" — ${a.answered}/${a.total} questions (${pct}%). Pick up where you left off.`,
      actionLabel: hi ? 'टेस्ट जारी रखें' : 'Continue test',
      actionRoute: `/exam/${a.attemptId}`,
      scrollAnchorId: 'home.continue_card',
    };
  }

  if (ctx.learning.enrolledSeries) {
    const s = ctx.learning.enrolledSeries;
    const title = hi ? s.titleHi || s.titleEn : s.titleEn;
    const rem = Math.max(0, s.totalTests - s.completedTests);
    return {
      text: hi
        ? `सीरीज़ "${title}" में ${rem} टेस्ट बाकी हैं। अगला टेस्ट हल करें।`
        : `Series "${title}" has ${rem} test(s) remaining. Try the next paper.`,
      actionLabel: hi ? 'सीरीज़ खोलें' : 'Open Series',
      actionRoute: `/series/${s.slug}`,
      scrollAnchorId: 'home.continue_card',
    };
  }

  return { text: hi ? 'जारी रखने के लिए होम पेज देखें।' : 'Check Home to continue.' };
}

/** Home-page-specific: Tournament rail guidance (eligible contests only). */
export function buildTournamentRailAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  const eligible = getEligibleContests(ctx);
  if (!ctx || eligible.length === 0) {
    return {
      text: hi
        ? 'अभी कोई पात्र लाइव या आगामी प्रतियोगिता नहीं दिख रही। 1v1 ईएलओ मुकाबला आज़माएँ!'
        : 'No eligible live or upcoming contests right now — try a 1v1 Elo Battle!',
      ...(ctx?.duels.enabled ? { actionLabel: hi ? '1v1 खेलें' : 'Play 1v1', actionRoute: '/arena?tab=quiz_battle' } : {}),
    };
  }

  const lines: string[] = [];
  eligible.slice(0, 3).forEach((c, i) => {
    const title = hi ? c.titleHi || c.titleEn : c.titleEn;
    const fee = c.entryMode === 'FREE' ? (hi ? 'मुफ़्त' : 'Free') : `${c.entryCoins} ${hi ? 'कॉइन' : 'Coins'}`;
    lines.push(`${i + 1}. "${title}" [${c.format}] · ${fee} · ${c.questionCount}Q/${c.durationMinutes}m`);
  });

  return {
    text: hi
      ? `पात्र प्रतियोगिताएँ:\n${lines.join('\n')}\nटैप करके नियम देखें और जुड़ें।`
      : `Eligible contests:\n${lines.join('\n')}\nTap to view rules & join.`,
    actionLabel: hi ? 'सभी प्रतियोगिताएँ' : 'All Contests',
    actionRoute: '/arena',
    ...(ctx.duels.enabled
      ? {
          secondaryActionLabel: hi ? '1v1 मुकाबला' : '1v1 Battle',
          secondaryActionRoute: '/arena?tab=quiz_battle',
        }
      : {}),
    scrollAnchorId: 'home.tournaments',
  };
}

/** Home-page-specific: Exam grid guidance. */
export function buildExamsAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (!ctx || !ctx.user.examNames.length) {
    return {
      text: hi ? 'प्रोफ़ाइल में परीक्षा सेट करके व्यक्तिगत अभ्यास प्राप्त करें।' : 'Set your target exam in Profile for personalized practice.',
      actionLabel: hi ? 'प्रोफ़ाइल देखें' : 'View Profile',
      actionRoute: '/profile',
    };
  }

  const exams = ctx.user.examNames.map((e) => (hi ? e.hi || e.en : e.en)).join(', ');
  return {
    text: hi ? `आपकी परीक्षाएँ: ${exams}। अभ्यास पेज पर इनके टेस्ट सीरीज़ देखें।` : `Your exams: ${exams}. Browse their test series in Practice.`,
    actionLabel: hi ? 'अभ्यास खोलें' : 'Open Practice',
    actionRoute: '/store',
    scrollAnchorId: 'home.exams',
  };
}

/** Home-page-specific: Daily Missions guidance (XP only, truthful). */
export function buildDailyMissionsAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (!ctx || !ctx.learning.missions?.length) {
    return { text: hi ? 'आज के लिए कोई दैनिक मिशन नहीं।' : 'No daily missions for today.' };
  }

  const pending = ctx.learning.missions.filter((m) => !m.done);
  const done = ctx.learning.missions.filter((m) => m.done).length;

  if (pending.length === 0) {
    return {
      text: hi ? `सभी ${done} मिशन पूरे! आपके स्तर के लिए XP जुड़ गई।` : `All ${done} missions complete! XP earned toward your level.`,
      actionLabel: hi ? 'प्रतियोगिता देखें' : 'View Compete',
      actionRoute: '/arena',
    };
  }

  const next = pending[0];
  const title = hi ? next.titleHi || next.titleEn : next.titleEn;
  const pct = next.target > 1 ? Math.round((next.progress / next.target) * 100) : 0;
  return {
    text: hi
      ? `अगला मिशन: "${title}" (${next.progress}/${next.target} · ${pct}%) — ${next.xp} XP इनाम।`
      : `Next mission: "${title}" (${next.progress}/${next.target} · ${pct}%) — ${next.xp} XP reward.`,
    actionLabel: hi ? 'मिशन देखें' : 'View Missions',
    actionRoute: '/home',
    scrollAnchorId: 'home.missions',
  };
}

/** Home-page-specific: Rewards card guidance. */
export function buildRewardsAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (!ctx || !ctx.dailyRewards?.enabled) {
    return { text: hi ? 'दैनिक इनाम सुविधा सक्रिय नहीं।' : 'Daily rewards not enabled.' };
  }

  if (ctx.dailyRewards.dailyClaimable) {
    return {
      text: hi
        ? `आज का चेक-इन (+${ctx.dailyRewards.nextDailyCoins} कॉइन) लेने के लिए तैयार! स्ट्रीक: ${ctx.dailyRewards.streakCount} दिन।`
        : `Daily check-in (+${ctx.dailyRewards.nextDailyCoins} Coins) ready! Streak: ${ctx.dailyRewards.streakCount} day(s).`,
      actionLabel: hi ? 'इनाम लें' : 'Claim Reward',
      actionRoute: '/home',
      scrollAnchorId: 'home.rewards',
    };
  }

  const nextMilestone = ctx.dailyRewards.milestones?.find((m) => !m.reached);
  if (nextMilestone) {
    return {
      text: hi
        ? `अगला मील का पत्थर: ${nextMilestone.days} दिन की स्ट्रीक पर ${nextMilestone.coins} कॉइन। वर्तमान: ${ctx.dailyRewards.streakCount} दिन।`
        : `Next milestone: ${nextMilestone.days}-day streak for ${nextMilestone.coins} Coins. Current: ${ctx.dailyRewards.streakCount} day(s).`,
      actionLabel: hi ? 'इनाम देखें' : 'View Rewards',
      actionRoute: '/wallet/rewards',
      scrollAnchorId: 'home.rewards',
    };
  }

  return {
    text: hi ? 'सभी मील के पत्थर पूरे! वॉलेट में पुरस्कार देखें।' : 'All milestones complete! Check Rewards in Wallet.',
    actionLabel: hi ? 'पुरस्कार देखें' : 'View Rewards',
    actionRoute: '/wallet/rewards',
  };
}

/** Home-page-specific: Next Goal / Nearest Reward guidance (Earned vs Purchased coins enforced). */
export function buildNextGoalAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (!ctx || !ctx.wallet.enabled || !ctx.commerce?.nextReward) {
    return { text: hi ? 'पुरस्कार के लिए पर्याप्त कॉइन होने पर सूचना मिलेगी।' : "You'll be notified when you have enough Coins for a reward." };
  }

  const reward = ctx.commerce.nextReward;
  const { allowsPurchased, relevantBalance, need, canTopUp } = resolveRewardBalance(reward, ctx);

  if (need === 0) {
    if (reward.eligible === false) {
      return {
        text: hi
          ? `"${reward.titleHi || reward.titleEn}" के लिए कॉइन पूरे हैं, लेकिन पुरस्कार पेज पर पात्रता नियम जाँचें।`
          : `You have the Coins for "${reward.titleEn}" — check eligibility requirements in Rewards.`,
        actionLabel: hi ? 'पात्रता देखें' : 'Check Rewards',
        actionRoute: '/wallet/rewards',
        scrollAnchorId: 'home.goal',
      };
    }
    return {
      text: hi
        ? `आप "${reward.titleHi || reward.titleEn}" रिडीम कर सकते हैं! पुरस्कार पेज खोलें।`
        : `You can claim "${reward.titleEn}"! Open Rewards.`,
      actionLabel: hi ? 'पुरस्कार लें' : 'Claim Reward',
      actionRoute: '/wallet/rewards',
      scrollAnchorId: 'home.goal',
    };
  }

  const pct = reward.coinCost > 0 ? Math.min(100, Math.round((relevantBalance / reward.coinCost) * 100)) : 0;
  const coinLabelEn = allowsPurchased ? 'Coins' : 'Earned Coins';
  const coinLabelHi = allowsPurchased ? 'कॉइन' : 'अर्जित कॉइन';

  return {
    text: hi
      ? `अगला लक्ष्य: "${reward.titleHi || reward.titleEn}" (${reward.coinCost} ${coinLabelHi}) — ${need} और चाहिए (${pct}% पूरा)।`
      : `Next goal: "${reward.titleEn}" (${reward.coinCost} ${coinLabelEn}) — need ${need} more (${pct}% complete).`,
    actionLabel: hi ? 'पुरस्कार देखें' : 'View Rewards',
    actionRoute: '/wallet/rewards',
    ...(canTopUp
      ? {
          secondaryActionLabel: hi ? 'कॉइन टॉप-अप' : 'Top Up Coins',
          secondaryActionRoute: '/wallet/topup',
        }
      : ctx.referral.enabled
        ? {
            secondaryActionLabel: hi ? 'रेफ़रल से कमाएँ' : 'Refer & Earn',
            secondaryActionRoute: '/wallet/referral',
          }
        : {}),
    scrollAnchorId: 'home.goal',
  };
}

/** Home-page-specific: Referral card guidance (uses referrerSignupBonusCoins, pendingFriends, canClaimInviteCode). */
export function buildReferralCardAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  if (!ctx || !ctx.referral.enabled) {
    return { text: hi ? 'रेफ़रल कार्यक्रम सक्रिय नहीं।' : 'Referral program not active.' };
  }

  const code = ctx.referral.code || '';
  const pending = ctx.referral.pendingFriends ?? 0;
  const bonus = ctx.referral.referrerSignupBonusCoins;
  const sharePayload = buildReferralSharePayload(ctx, hi);
  const claimNoteEn = ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed ? ' You can also claim a friend’s invite code.' : '';
  const claimNoteHi = ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed ? ' आप मित्र का इनवाइट कोड भी जोड़ सकते हैं।' : '';

  if (ctx.referral.totalFriends === 0) {
    const bonusEn = bonus > 0 ? ` Qualified first invite earns ${bonus} Coins!` : ' Review active terms before sharing.';
    const bonusHi = bonus > 0 ? ` योग्य पहले निमंत्रण पर ${bonus} कॉइन मिलेंगे!` : ' साझा करने से पहले लागू शर्तें देखें।';
    return {
      text: hi
        ? `आपका रेफ़रल कोड: ${code}${pending > 0 ? ` (${pending} लंबित)` : ''}।${bonusHi}${claimNoteHi}`
        : `Your referral code: ${code}${pending > 0 ? ` (${pending} pending)` : ''}.${bonusEn}${claimNoteEn}`,
      actionLabel: hi ? 'रेफ़रल पेज' : 'Referral Page',
      actionRoute: '/wallet/referral',
      ...(code ? { copyText: code, copyLabel: hi ? 'कोड कॉपी करें' : 'Copy code' } : {}),
      ...(sharePayload.shareText ? { shareText: sharePayload.shareText, shareLabel: hi ? 'लिंक साझा करें' : 'Share invite' } : {}),
      scrollAnchorId: 'home.referral',
    };
  }

  return {
    text: hi
      ? `${ctx.referral.totalFriends} दोस्त आमंत्रित, ${pending} लंबित। पुरस्कार और शर्तें देखें।${claimNoteHi}`
      : `${ctx.referral.totalFriends} friend(s) invited, ${pending} pending. View rewards & terms.${claimNoteEn}`,
    actionLabel: hi ? 'रेफ़रल देखें' : 'View Referral',
    actionRoute: '/wallet/referral',
    ...(code ? { copyText: code, copyLabel: hi ? 'कोड कॉपी करें' : 'Copy code' } : {}),
    ...(sharePayload.shareText ? { shareText: sharePayload.shareText, shareLabel: hi ? 'लिंक साझा करें' : 'Share invite' } : {}),
    scrollAnchorId: 'home.referral',
  };
}

/** Home-page-specific: Smart welcome for new users (never claims Practice earns Coins). */
export function buildSmartWelcomeAdvice(ctx: PetContextDto | null, hi: boolean, profile?: PetBehaviorProfile): PetAdvice {
  if (!ctx || ctx.learning.testsCompleted > 0) return { text: '' };

  const isNew = profile?.persona === 'newcomer' || (ctx.user.accountAgeDays ?? 99) <= 1;
  if (!isNew) return { text: '' };

  return {
    text: hi
      ? `स्वागत है ${ctx.user.firstName}! अपनी सटीकता जाँचने के लिए अभ्यास में एक मुफ़्त झलक टेस्ट से शुरुआत करें।`
      : `Welcome ${ctx.user.firstName}! Start with a free preview test in Practice to benchmark your accuracy.`,
    actionLabel: hi ? 'मुफ़्त टेस्ट शुरू करें' : 'Start Free Test',
    actionRoute: '/store',
    secondaryActionLabel: hi ? 'पेज गाइड देखें' : 'Show Me Around',
    secondaryActionRoute: undefined,
    scrollAnchorId: 'home.greeting',
  };
}

/** Practice Store & Series Detail context events focused on discovery, confidence, and purchase fit. */
export function deriveStorePageContextEvents(
  ctx: PetContextDto,
  settings: PetConfig,
  profile: PetBehaviorProfile | null,
  now = Date.now(),
  currentRoute = '/store',
): PetMicroEvent[] {
  const events: PetMicroEvent[] = [];
  const normRoute = normalizePetRoute(currentRoute);
  const onStore = normRoute === '/store';
  const onSeries = normRoute.startsWith('/series/');
  if (!onStore && !onSeries) return events;

  const owned = new Set(ctx.commerce?.ownedSeriesIds ?? []);
  const unowned = (ctx.commerce?.recommendedSeries ?? []).filter((r) => !owned.has(r.id));
  const balance = ctx.wallet.availableCoins;

  if (onStore) {
    // 1. Store carousel spotlight if genuine STORE_CAROUSEL banner is active
    const storeBanners = ctx.promotions?.ads?.filter((a) => a.placement === 'STORE_CAROUSEL' && a.active !== false) ?? [];
    const carouselRule = ruleById(settings, 'store_carousel_spotlight');
    if (
      storeBanners.length > 0 &&
      (!carouselRule || carouselRule.enabled) &&
      (!profile || !isCategoryCoolingDown(profile, 'store_carousel', ruleCooldownMs(carouselRule, 600), now))
    ) {
      const b = storeBanners[0];
      const adRoute = adActionRoute(b);
      const titleHi = b.titleHi || b.titleEn;
      const { messageEn, messageHi } = resolveRuleCopy(
        carouselRule,
        `Featured Store bundle: "${b.titleEn}". Tap to view tests inside!`,
        `स्टोर विशेष बंडल: "${titleHi}"। शामिल टेस्ट देखने के लिए टैप करें!`,
        { title: b.titleEn },
      );
      events.push({
        id: `store:banner:${b.id}`,
        ruleId: 'store_carousel_spotlight',
        priority: carouselRule?.priority ?? 21,
        dedupeKey: `store:banner:${b.id}`,
        createdAt: now,
        expiresAt: now + 6 * 60_000,
        animation: carouselRule?.animation ?? 'Pointing_Left',
        messageEn,
        messageHi: carouselRule?.hi?.trim() ? renderPetTemplate(carouselRule.hi, { title: titleHi }) : messageHi,
        actionLabelEn: b.ctaEn || 'Explore',
        actionLabelHi: b.ctaHi || 'देखें',
        actionRoute: adRoute ?? '/store',
        scrollAnchorId: 'store.carousel',
        dismissCategory: 'store_carousel',
        trackClickEvent: 'ad_clicked',
        peekZone: 'upper-right',
      });
    }

    // 2. Active Limited-Time Discount Events spotlight (`store_events_spotlight`)
    const liveEvents = getLiveDiscountEvents(ctx, now);
    const eventsRule = ruleById(settings, 'store_events_spotlight');
    if (
      liveEvents.length > 0 &&
      settings.promotionsEnabled &&
      (!eventsRule || eventsRule.enabled) &&
      (!profile || !isCategoryCoolingDown(profile, 'store_events', ruleCooldownMs(eventsRule, 900), now))
    ) {
      const liveEv = liveEvents[0];
      const evTitleEn = liveEv.titleEn;
      const evTitleHi = liveEv.titleHi || liveEv.titleEn;
      const countdownEn = formatRealCountdown(liveEv.endsAt, now, false);
      const countdownHi = formatRealCountdown(liveEv.endsAt, now, true);
      const matchedSeries =
        unowned.find((s) => s.activeDiscountEventSlug === liveEv.slug) ??
        unowned.find((s) => s.mrpCoins && s.mrpCoins > s.priceCoins);
      const discountDescEn =
        liveEv.discountType === 'PERCENT' && liveEv.percentOff
          ? `${liveEv.percentOff}% off`
          : liveEv.amountOffPaise
            ? `${Math.round(liveEv.amountOffPaise / Math.max(1, ctx.wallet.coinValuePaise))} Coins off`
            : 'Discounted pricing';
      const discountDescHi =
        liveEv.discountType === 'PERCENT' && liveEv.percentOff
          ? `${liveEv.percentOff}% छूट`
          : liveEv.amountOffPaise
            ? `${Math.round(liveEv.amountOffPaise / Math.max(1, ctx.wallet.coinValuePaise))} कॉइन छूट`
            : 'विशेष छूट मूल्य';

      const seriesPricingEn = matchedSeries
        ? ` — "${matchedSeries.titleEn}" is ${matchedSeries.priceCoins} Coins${matchedSeries.mrpCoins ? ` (was ${matchedSeries.mrpCoins})` : ''}`
        : '';
      const seriesPricingHi = matchedSeries
        ? ` — "${matchedSeries.titleHi || matchedSeries.titleEn}" अब ${matchedSeries.priceCoins} कॉइन में${matchedSeries.mrpCoins ? ` (पहले ${matchedSeries.mrpCoins})` : ''}`
        : '';

      const fallbackEn = `${evTitleEn} (${discountDescEn})${seriesPricingEn}${countdownEn ? ` · Ends in ${countdownEn}` : ''}.`;
      const fallbackHi = `${evTitleHi} (${discountDescHi})${seriesPricingHi}${countdownHi ? ` · ${countdownHi} शेष` : ''}।`;
      const { messageEn, messageHi } = resolveRuleCopy(
        eventsRule,
        fallbackEn,
        fallbackHi,
        { title: evTitleEn },
        { preferComputedUnlessCustomized: true },
      );

      events.push({
        id: `store:event:${liveEv.slug}`,
        ruleId: 'store_events_spotlight',
        priority: eventsRule?.priority ?? 23,
        dedupeKey: `store:event:${liveEv.slug}:${matchedSeries?.priceCoins ?? liveEv.seriesCount}`,
        createdAt: now,
        expiresAt: now + 8 * 60_000,
        animation: eventsRule?.animation ?? 'Pointing_Left',
        messageEn,
        messageHi,
        actionLabelEn: matchedSeries ? 'Inspect Deal' : 'Browse Deals',
        actionLabelHi: matchedSeries ? 'ऑफ़र देखें' : 'छूट वाली सीरीज़',
        actionRoute: matchedSeries ? `/series/${matchedSeries.slug}` : '/store?pricing=discounted',
        ...(matchedSeries
          ? {
              secondaryActionLabelEn: 'All Event Deals',
              secondaryActionLabelHi: 'सभी छूट देखें',
              secondaryActionRoute: '/store?pricing=discounted',
            }
          : {}),
        scrollAnchorId: 'store.events',
        dismissCategory: 'store_events',
        trackClickEvent: 'recommendation_followed',
        peekZone: 'upper-right',
      });
    }

    // 3. Affordable immediately with current Coins
    const affordablePaid = unowned
      .filter((r) => ctx.wallet.enabled && balance > 0 && r.priceCoins > 0 && r.priceCoins <= balance)
      .sort((a, b) => b.totalTests - a.totalTests)[0];

    const balanceRule = ruleById(settings, 'store_within_balance');
    if (
      affordablePaid &&
      settings.recommendations &&
      settings.autonomyEnabled &&
      (!balanceRule || balanceRule.enabled) &&
      (!profile || !isCategoryCoolingDown(profile, 'store_balance', ruleCooldownMs(balanceRule, 600), now))
    ) {
      const titleHi = affordablePaid.titleHi || affordablePaid.titleEn;
      const { messageEn, messageHi } = resolveRuleCopy(
        balanceRule,
        `${ctx.user.firstName}, you have ${balance} Coins — enough to unlock "${affordablePaid.titleEn}" (${affordablePaid.totalTests} tests) for ${affordablePaid.priceCoins} Coins now.`,
        `${ctx.user.firstName}, आपके पास ${balance} कॉइन हैं — "${titleHi}" (${affordablePaid.totalTests} टेस्ट) अभी ${affordablePaid.priceCoins} कॉइन में अनलॉक हो सकता है!`,
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: `store:balance:${affordablePaid.slug}`,
        ruleId: 'store_within_balance',
        priority: balanceRule?.priority ?? 24,
        dedupeKey: `store:balance:${affordablePaid.slug}:${balance}`,
        createdAt: now,
        expiresAt: now + 8 * 60_000,
        animation: balanceRule?.animation ?? 'Celebration',
        messageEn,
        messageHi,
        actionLabelEn: 'Inspect series',
        actionLabelHi: 'सीरीज़ देखें',
        actionRoute: `/series/${affordablePaid.slug}`,
        scrollAnchorId: 'store.within_balance',
        dismissCategory: 'store_balance',
        trackClickEvent: 'recommendation_followed',
        peekZone: 'middle-right',
      });
    }

    // 4. Personalized exam / weak subject + free sample trial hook
    const topRec =
      unowned.find((r) => r.freeTestCount > 0 && r.pricePaise > 0) ??
      unowned.find((r) => r.totalTests > 0) ??
      unowned[0];

    const recRule = ruleById(settings, 'store_recommended_nudge');
    if (
      topRec &&
      settings.recommendations &&
      settings.autonomyEnabled &&
      (!recRule || recRule.enabled) &&
      (!profile || !isCategoryCoolingDown(profile, 'store_rec', ruleCooldownMs(recRule, 600), now))
    ) {
      const weakSubj = ctx.learning.weakSubject;
      const titleHi = topRec.titleHi || topRec.titleEn;
      const reasonEn = weakSubj
        ? `Great fit to strengthen ${weakSubj.nameEn} (${weakSubj.accuracy}% accuracy)`
        : topRec.examNameEn
          ? `Matched to ${topRec.examNameEn} prep`
          : 'Curated for steady accuracy gains';
      const reasonHi = weakSubj
        ? `${weakSubj.nameHi ?? weakSubj.nameEn} (${weakSubj.accuracy}% सटीकता) सुधारने के लिए उपयुक्त`
        : topRec.examNameHi || topRec.examNameEn
          ? `${topRec.examNameHi || topRec.examNameEn} तैयारी के अनुसार`
          : 'नियमित अभ्यास और सटीकता के लिए चुनिंदा';

      const fallbackEn =
        topRec.freeTestCount > 0
          ? `${reasonEn}: try a free sample inside "${topRec.titleEn}" (${topRec.totalTests} tests) before unlocking.`
          : `${reasonEn}: explore "${topRec.titleEn}" (${topRec.totalTests} tests).`;
      const fallbackHi =
        topRec.freeTestCount > 0
          ? `${reasonHi}: अनलॉक करने से पहले "${titleHi}" का मुफ़्त सैंपल टेस्ट आज़माएँ।`
          : `${reasonHi}: "${titleHi}" (${topRec.totalTests} टेस्ट) देखें।`;
      const { messageEn, messageHi } = resolveRuleCopy(recRule, fallbackEn, fallbackHi, {}, { preferComputedUnlessCustomized: true });

      events.push({
        id: `store:rec:${topRec.slug}`,
        ruleId: 'store_recommended_nudge',
        priority: recRule?.priority ?? 23,
        dedupeKey: `store:rec:${topRec.slug}`,
        createdAt: now,
        expiresAt: now + 8 * 60_000,
        animation: recRule?.animation ?? 'Pointing_Left',
        messageEn,
        messageHi,
        actionLabelEn: topRec.freeTestCount > 0 ? 'Try free sample' : 'View series',
        actionLabelHi: topRec.freeTestCount > 0 ? 'मुफ़्त सैंपल आज़माएँ' : 'सीरीज़ देखें',
        actionRoute: `/series/${topRec.slug}`,
        scrollAnchorId: 'store.recommended',
        dismissCategory: 'store_rec',
        trackClickEvent: 'recommendation_followed',
        peekZone: 'middle-right',
      });
    }

    // 5. Genuine MRP savings highlight
    const discounted = unowned
      .filter((r) => r.mrpCoins && r.mrpCoins > r.priceCoins && r.priceCoins > 0)
      .sort((a, b) => (b.mrpCoins ?? 0) - b.priceCoins - ((a.mrpCoins ?? 0) - a.priceCoins))[0];

    const offersRule = ruleById(settings, 'store_offers_savings');
    if (
      discounted &&
      settings.promotionsEnabled &&
      (!offersRule || offersRule.enabled) &&
      (!profile || !isCategoryCoolingDown(profile, 'store_offers', ruleCooldownMs(offersRule, 900), now))
    ) {
      const saveCoins = (discounted.mrpCoins ?? 0) - discounted.priceCoins;
      const pct = discounted.mrpCoins ? Math.round((saveCoins / discounted.mrpCoins) * 100) : 0;
      const titleHi = discounted.titleHi || discounted.titleEn;
      const { messageEn, messageHi } = resolveRuleCopy(
        offersRule,
        `Save ${saveCoins} Coins (${pct}% off) on "${discounted.titleEn}" (${discounted.priceCoins} Coins) — check active coupons inside.`,
        `"${titleHi}" पर ${saveCoins} कॉइन (${pct}% छूट) बचाएँ (${discounted.priceCoins} कॉइन) — अंदर सक्रिय कूपन भी देखें!`,
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: `store:deal:${discounted.slug}`,
        ruleId: 'store_offers_savings',
        priority: offersRule?.priority ?? 22,
        dedupeKey: `store:deal:${discounted.slug}:${pct}`,
        createdAt: now,
        expiresAt: now + 10 * 60_000,
        animation: offersRule?.animation ?? 'Pointing_Left',
        messageEn,
        messageHi,
        actionLabelEn: 'See offer',
        actionLabelHi: 'ऑफ़र देखें',
        actionRoute: `/series/${discounted.slug}`,
        scrollAnchorId: 'store.offers',
        dismissCategory: 'store_offers',
        trackClickEvent: 'recommendation_followed',
        peekZone: 'lower-right',
      });
    }

    // 6. Recently viewed unowned series resume nudge (`store_recent_resume`)
    const recentUnowned = (ctx.commerce?.recentlyViewedSeries ?? []).find((r) => !owned.has(r.id));
    const recentRule = ruleById(settings, 'store_recent_resume');
    if (
      recentUnowned &&
      settings.recommendations &&
      (!recentRule || recentRule.enabled) &&
      (!profile || !isCategoryCoolingDown(profile, 'store_recent', ruleCooldownMs(recentRule, 900), now))
    ) {
      const priceCoins = Math.round(recentUnowned.pricePaise / Math.max(1, ctx.wallet.coinValuePaise));
      const { messageEn, messageHi } = resolveRuleCopy(
        recentRule,
        `Still comparing "${recentUnowned.titleEn}" (${priceCoins > 0 ? `${priceCoins} Coins` : 'Free'})? Check mock counts and student reviews.`,
        `क्या आप "${recentUnowned.titleEn}" (${priceCoins > 0 ? `${priceCoins} कॉइन` : 'मुफ़्त'}) की तुलना कर रहे हैं? मॉक टेस्ट और समीक्षाएँ देखें।`,
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: `store:recent:${recentUnowned.slug}`,
        ruleId: 'store_recent_resume',
        priority: recentRule?.priority ?? 18,
        dedupeKey: `store:recent:${recentUnowned.slug}`,
        createdAt: now,
        expiresAt: now + 10 * 60_000,
        animation: recentRule?.animation ?? 'Thinking',
        messageEn,
        messageHi,
        actionLabelEn: 'Resume Series',
        actionLabelHi: 'सीरीज़ खोलें',
        actionRoute: `/series/${recentUnowned.slug}`,
        scrollAnchorId: 'store.recent',
        dismissCategory: 'store_recent',
        trackClickEvent: 'recommendation_followed',
      });
    }

    // 7. Free sample / zero-cost discovery hook
    const freeRule = ruleById(settings, 'store_free_sample_hook');
    if (
      (Object.keys(profile?.anchorClicks ?? {}).some((a) => a.startsWith('store.')) || ctx.learning.testsCompleted > 0) &&
      unowned.some((r) => r.pricePaise === 0 || r.freeTestCount > 0) &&
      (!freeRule || freeRule.enabled) &&
      (!profile || !isCategoryCoolingDown(profile, 'store_free', ruleCooldownMs(freeRule, 900), now))
    ) {
      const { messageEn, messageHi } = resolveRuleCopy(
        freeRule,
        'Compare full-length mocks, PYQs, or try free sample papers to pick what helps your score most.',
        'फुल मॉक, PYQ और मुफ़्त सैंपल पेपर की तुलना करके अपने स्कोर के लिए सबसे उपयोगी सीरीज़ चुनें।',
        {},
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: 'store:free:discovery',
        ruleId: 'store_free_sample_hook',
        priority: freeRule?.priority ?? 19,
        dedupeKey: `store:free:${ctx.user.id}`,
        createdAt: now,
        expiresAt: now + 15 * 60_000,
        animation: freeRule?.animation ?? 'Pointing_Left',
        messageEn,
        messageHi,
        actionLabelEn: 'Browse free',
        actionLabelHi: 'निःशुल्क देखें',
        actionRoute: '/store?pricing=sample_available',
        scrollAnchorId: 'store.free',
        dismissCategory: 'store_free',
        trackClickEvent: 'recommendation_followed',
      });
    }
  } else if (onSeries) {
    // On `/series/:slug`: ONLY emit `/series/:slug`-valid anchors (`series.*`), never `/store`-only anchors!
    const currentSlug = normRoute.slice('/series/'.length);
    const currentSeries = unowned.find((r) => r.slug === currentSlug);
    const liveEvents = getLiveDiscountEvents(ctx, now);
    const matchedEv = currentSeries?.activeDiscountEventSlug
      ? liveEvents.find((ev) => ev.slug === currentSeries.activeDiscountEventSlug)
      : undefined;
    const eventsRule = ruleById(settings, 'store_events_spotlight');
    if (
      currentSeries &&
      matchedEv &&
      settings.promotionsEnabled &&
      (!eventsRule || eventsRule.enabled) &&
      (!profile || !isCategoryCoolingDown(profile, `series_event:${currentSlug}`, ruleCooldownMs(eventsRule, 900), now))
    ) {
      const countdownEn = formatRealCountdown(matchedEv.endsAt, now, false);
      const countdownHi = formatRealCountdown(matchedEv.endsAt, now, true);
      const { messageEn, messageHi } = resolveRuleCopy(
        eventsRule,
        `"${matchedEv.titleEn}" applies to "${currentSeries.titleEn}": ${currentSeries.priceCoins} Coins${currentSeries.mrpCoins ? ` (MRP ${currentSeries.mrpCoins} Coins)` : ''}${countdownEn ? ` · Ends in ${countdownEn}` : ''}.`,
        `"${matchedEv.titleHi || matchedEv.titleEn}" के तहत "${currentSeries.titleHi || currentSeries.titleEn}" अब ${currentSeries.priceCoins} कॉइन में${currentSeries.mrpCoins ? ` (मूल ${currentSeries.mrpCoins} कॉइन)` : ''}${countdownHi ? ` · ${countdownHi} शेष` : ''}।`,
        { title: matchedEv.titleEn },
        { preferComputedUnlessCustomized: true },
      );
      events.push({
        id: `series:event:${currentSlug}`,
        ruleId: 'store_events_spotlight',
        priority: eventsRule?.priority ?? 23,
        dedupeKey: `series:event:${currentSlug}:${currentSeries.priceCoins}`,
        createdAt: now,
        expiresAt: now + 8 * 60_000,
        animation: eventsRule?.animation ?? 'Pointing_Left',
        messageEn,
        messageHi,
        actionLabelEn: 'Check Pricing',
        actionLabelHi: 'मूल्य देखें',
        actionRoute: `/series/${currentSlug}`,
        scrollAnchorId: 'series.discount',
        dismissCategory: `series_event:${currentSlug}`,
        trackClickEvent: 'recommendation_followed',
      });
    }
  }

  return events;
}

/** Interactive Pet advice: "Pick best series for me" from Pet quick menu while in Store or Series detail. */
export function buildStorePickAdvice(
  ctx: PetContextDto | null,
  hi: boolean,
  profile?: PetBehaviorProfile,
  currentRoute = '/store',
): PetAdvice {
  const onStore = normalizePetRoute(currentRoute) === '/store';
  if (!ctx) {
    return {
      text: hi ? 'स्टोर में खोज और फ़िल्टर से अपनी परीक्षा की सीरीज़ चुनें।' : 'Browse Store categories or filters to pick a series matching your exam.',
      actionLabel: hi ? 'अभ्यास स्टोर' : 'Browse Store',
      actionRoute: '/store',
      ...(onStore ? { scrollAnchorId: 'store.recommended' } : {}),
    };
  }

  const owned = new Set(ctx.commerce?.ownedSeriesIds ?? []);
  const unowned = (ctx.commerce?.recommendedSeries ?? []).filter((r) => !owned.has(r.id));
  const target =
    unowned.find((r) => r.freeTestCount > 0) ??
    unowned.find((r) => ctx.wallet.availableCoins >= r.priceCoins) ??
    unowned[0];

  if (!target) {
    return {
      text: hi
        ? 'आप पहले से ही सुझाई गई मुख्य सीरीज़ अनलॉक कर चुके हैं! सभी परीक्षाओं के और पेपर देखें।'
        : 'You already unlocked our top recommended series! Explore full mock and PYQ filters for more practice.',
      actionLabel: hi ? 'सभी देखें' : 'Browse catalog',
      actionRoute: '/store?browse=1',
      ...(onStore ? { scrollAnchorId: 'store.browse' } : {}),
    };
  }

  const title = hi ? target.titleHi || target.titleEn : target.titleEn;
  const weak = ctx.learning.weakSubject;
  const weakText = weak
    ? hi
      ? `${weak.nameHi ?? weak.nameEn} (${weak.accuracy}% सटीकता) सुधारने के लिए `
      : `To lift ${weak.nameEn} (${weak.accuracy}% accuracy), `
    : '';
  const sampleNote =
    target.freeTestCount > 0
      ? hi
        ? ` इसमें ${target.freeTestCount} मुफ़्त सैंपल टेस्ट शामिल हैं।`
        : ` It includes ${target.freeTestCount} free sample test(s) so you can check quality first.`
      : '';
  const speedNote =
    profile?.persona === 'competitor' && !hi
      ? ' Timed exam mode inside builds tournament speed too.'
      : '';

  return {
    text: hi
      ? `${weakText}"${title}" (${target.totalTests} टेस्ट) आपके लिए बेहतरीन विकल्प है।${sampleNote}`
      : `${weakText}"${title}" (${target.totalTests} tests) is our best match for you.${sampleNote}${speedNote}`,
    actionLabel: hi ? 'सीरीज़ खोलें' : 'Open series',
    actionRoute: `/series/${target.slug}`,
    ...(onStore ? { scrollAnchorId: 'store.recommended' } : {}),
  };
}

/** Interactive Pet advice: "Best deals & how to save Coins" on Store / Series pages. */
export function buildStoreDealsAdvice(
  ctx: PetContextDto | null,
  hi: boolean,
  currentRoute = '/store',
): PetAdvice {
  const onStore = normalizePetRoute(currentRoute) === '/store';
  const onSeries = normalizePetRoute(currentRoute).startsWith('/series/');
  if (!ctx) {
    return {
      text: hi ? 'छूट और कूपन वाली सीरीज़ के लिए ऑफ़र फ़िल्टर देखें।' : 'Use Offers & Deals filters to see genuine discounts and active coupon codes.',
      actionLabel: hi ? 'ऑफ़र देखें' : 'View Deals',
      actionRoute: '/store?pricing=discounted',
      ...(onStore ? { scrollAnchorId: 'store.offers' } : {}),
    };
  }

  const owned = new Set(ctx.commerce?.ownedSeriesIds ?? []);
  const unowned = (ctx.commerce?.recommendedSeries ?? []).filter((r) => !owned.has(r.id));
  const discounted = unowned.find((r) => r.mrpCoins && r.mrpCoins > r.priceCoins);
  const balance = ctx.wallet.availableCoins;

  if (discounted) {
    const title = hi ? discounted.titleHi || discounted.titleEn : discounted.titleEn;
    const saved = (discounted.mrpCoins ?? 0) - discounted.priceCoins;
    const shortfall = Math.max(0, discounted.priceCoins - balance);
    const canTopUp = shortfall > 0 && ctx.wallet.topUpEnabled && canMinorTopUp(ctx);
    return {
      text:
        shortfall === 0
          ? hi
            ? `"${title}" पर ${saved} कॉइन की बचत मिल रही है और आपके वॉलेट (${balance} कॉइन) में इसे अभी अनलॉक करने के लिए पर्याप्त कॉइन हैं!`
            : `Save ${saved} Coins on "${title}" — and your ${balance} Coin balance covers it right now!`
          : hi
            ? `"${title}" पर ${saved} कॉइन की बचत है (${discounted.priceCoins} कॉइन)। आप वॉलेट में कॉइन जोड़कर या कूपन लगाकर अनलॉक कर सकते हैं।`
            : `Save ${saved} Coins on "${title}" (${discounted.priceCoins} Coins). Check active coupons inside${canTopUp ? ` or top up ${shortfall} Coins anytime` : ''}.`,
      actionLabel: shortfall === 0 ? (hi ? 'अभी देखें' : 'Open deal') : hi ? 'ऑफ़र देखें' : 'See offer',
      actionRoute: `/series/${discounted.slug}`,
      ...(canTopUp
        ? {
            secondaryActionLabel: hi ? 'कॉइन जोड़ें' : 'Top up Coins',
            secondaryActionRoute: `/wallet/topup?returnTo=${encodeURIComponent(currentRoute || '/store')}`,
          }
        : {}),
      ...(onStore ? { scrollAnchorId: 'store.offers' } : onSeries && currentRoute === `/series/${discounted.slug}` ? { scrollAnchorId: 'series.purchase' } : {}),
    };
  }

  const within = unowned.find((r) => r.priceCoins > 0 && r.priceCoins <= balance);
  if (within) {
    const title = hi ? within.titleHi || within.titleEn : within.titleEn;
    return {
      text: hi
        ? `आपके ${balance} कॉइन से "${title}" (${within.priceCoins} कॉइन) तुरंत अनलॉक हो सकती है!`
        : `Your ${balance} Coins can immediately unlock "${title}" (${within.priceCoins} Coins) with no extra top-up needed.`,
      actionLabel: hi ? 'सीरीज़ देखें' : 'Open series',
      actionRoute: `/series/${within.slug}`,
      ...(onStore ? { scrollAnchorId: 'store.within_balance' } : {}),
    };
  }

  return {
    text: hi
      ? `आपके पास ${balance} कॉइन हैं। पहले निःशुल्क अभ्यास सीरीज़ और सैंपल टेस्ट आज़माएँ, या सक्रिय कूपन देखें।`
      : `You have ${balance} Coins. Try free mocks & sample tests first, or browse active coupons and deals anytime.`,
    actionLabel: hi ? 'निःशुल्क अभ्यास' : 'Free series',
    actionRoute: '/store?pricing=free',
    ...(onStore ? { scrollAnchorId: 'store.free' } : {}),
  };
}

/** Store anchor spotlight metadata for live limited-time discount events and guided discovery. */
export const STORE_ANCHOR_SPOTLIGHTS: Record<
  string,
  {
    anchorId: string;
    titleEn: string;
    titleHi: string;
    bodyEn: string;
    bodyHi: string;
    actionLabelEn: string;
    actionLabelHi: string;
    actionRoute: string;
  }
> = {
  'store.events': {
    anchorId: 'store.events',
    titleEn: 'Limited-Time Discount Events',
    titleHi: 'सीमित समय छूट इवेंट',
    bodyEn:
      'Active store sale banners apply automatic Coin discounts to matching test series. Tap any live event card to filter discounted series before its timer ends.',
    bodyHi:
      'स्टोर के सक्रिय सेल बैनर चुनिंदा टेस्ट सीरीज़ पर अपने आप कॉइन छूट लागू करते हैं। टाइमर समाप्त होने से पहले छूट वाली सीरीज़ देखने के लिए किसी भी लाइव इवेंट कार्ड पर टैप करें।',
    actionLabelEn: 'Browse discounted series',
    actionLabelHi: 'छूट वाली सीरीज़ देखें',
    actionRoute: '/store?pricing=discounted',
  },
};

/** Interactive Pet coaching for the `store.events` limited-time discount event anchor. */
export function buildStoreEventsAdvice(
  ctx: PetContextDto | null,
  hi: boolean,
  currentRoute = '/store',
): PetAdvice {
  const spot = STORE_ANCHOR_SPOTLIGHTS['store.events'];
  const onStore = normalizePetRoute(currentRoute) === '/store';
  const now = Date.now();
  const liveEvents = getLiveDiscountEvents(ctx, now);
  const owned = new Set(ctx?.commerce?.ownedSeriesIds ?? []);
  const unowned = (ctx?.commerce?.recommendedSeries ?? []).filter((r) => !owned.has(r.id));

  if (liveEvents.length > 0) {
    const ev = liveEvents[0];
    const countdownEn = formatRealCountdown(ev.endsAt, now, false);
    const countdownHi = formatRealCountdown(ev.endsAt, now, true);
    const matchedSeries =
      unowned.find((r) => r.activeDiscountEventSlug === ev.slug) ??
      unowned.find((r) => r.mrpCoins && r.mrpCoins > r.priceCoins);
    const coinVal = Math.max(1, ctx?.wallet.coinValuePaise ?? 10);
    const offerEn =
      ev.discountType === 'PERCENT' && ev.percentOff
        ? `${ev.percentOff}% off`
        : ev.amountOffPaise
          ? `${Math.round(ev.amountOffPaise / coinVal)} Coins off`
          : 'Sale pricing';
    const offerHi =
      ev.discountType === 'PERCENT' && ev.percentOff
        ? `${ev.percentOff}% छूट`
        : ev.amountOffPaise
          ? `${Math.round(ev.amountOffPaise / coinVal)} कॉइन छूट`
          : 'विशेष छूट';

    if (matchedSeries) {
      const title = hi ? matchedSeries.titleHi || matchedSeries.titleEn : matchedSeries.titleEn;
      const saved = (matchedSeries.mrpCoins ?? 0) - matchedSeries.priceCoins;
      return {
        text: hi
          ? `"${ev.titleHi || ev.titleEn}" (${offerHi}${countdownHi ? ` · ${countdownHi} शेष` : ''}): "${title}" अब ${matchedSeries.priceCoins} कॉइन में${saved > 0 ? ` (${saved} कॉइन की बचत)` : ''} उपलब्ध है।`
          : `"${ev.titleEn}" (${offerEn}${countdownEn ? ` · ends in ${countdownEn}` : ''}): "${title}" is now ${matchedSeries.priceCoins} Coins${saved > 0 ? ` (saves ${saved} Coins)` : ''}.`,
        actionLabel: hi ? 'ऑफ़र देखें' : 'Inspect deal',
        actionRoute: `/series/${matchedSeries.slug}`,
        secondaryActionLabel: hi ? spot.actionLabelHi : spot.actionLabelEn,
        secondaryActionRoute: spot.actionRoute,
        ...(onStore ? { scrollAnchorId: 'store.events' } : {}),
      };
    }

    return {
      text: hi
        ? `"${ev.titleHi || ev.titleEn}" (${offerHi}) ${ev.seriesCount} टेस्ट सीरीज़ पर सक्रिय है${countdownHi ? ` · समाप्त होने में ${countdownHi}` : ''}।`
        : `"${ev.titleEn}" (${offerEn}) is active on ${ev.seriesCount} test series${countdownEn ? ` · ends in ${countdownEn}` : ''}.`,
      actionLabel: hi ? spot.actionLabelHi : spot.actionLabelEn,
      actionRoute: spot.actionRoute,
      ...(onStore ? { scrollAnchorId: 'store.events' } : {}),
    };
  }

  const discounted = unowned.find((r) => r.mrpCoins && r.mrpCoins > r.priceCoins);
  if (discounted) {
    const title = hi ? discounted.titleHi || discounted.titleEn : discounted.titleEn;
    const saved = (discounted.mrpCoins ?? 0) - discounted.priceCoins;
    return {
      text: hi
        ? `"${title}" पर अभी ${saved} कॉइन की बचत उपलब्ध है (${discounted.priceCoins} कॉइन)। सक्रिय छूट अपने आप लागू होती है—ध्यान रखें कि अधिकांश सेल इवेंट के साथ कूपन कोड नहीं जुड़ते।`
        : `"${title}" currently saves ${saved} Coins (${discounted.priceCoins} Coins). Live sale discounts apply automatically—note that promo coupons usually do not stack on top of event sales.`,
      actionLabel: hi ? 'ऑफ़र देखें' : 'Inspect deal',
      actionRoute: `/series/${discounted.slug}`,
      secondaryActionLabel: hi ? spot.actionLabelHi : spot.actionLabelEn,
      secondaryActionRoute: spot.actionRoute,
      ...(onStore ? { scrollAnchorId: 'store.events' } : {}),
    };
  }

  return {
    text: hi ? spot.bodyHi : spot.bodyEn,
    actionLabel: hi ? spot.actionLabelHi : spot.actionLabelEn,
    actionRoute: spot.actionRoute,
    ...(onStore ? { scrollAnchorId: 'store.events' } : {}),
  };
}

function extractSubTabFromPath(rawPath: string): string | undefined {
  const qIdx = rawPath.indexOf('?');
  if (qIdx < 0) return undefined;
  const query = rawPath.slice(qIdx + 1).split('#')[0];
  for (const part of query.split('&')) {
    const [k, v] = part.split('=');
    if (k === 'tab' && v) {
      return decodeURIComponent(v).trim();
    }
  }
  return undefined;
}

function addActionIfValid(
  list: PetContextualAssistantAction[],
  action: PetContextualAssistantAction,
  validAnchors: Set<string>,
) {
  if (list.length >= 3) return;
  if (list.some((a) => a.id === action.id)) return;
  if (action.route && list.some((a) => a.route === action.route && a.scrollAnchorId === action.scrollAnchorId)) {
    return;
  }
  const sanitizedAnchor =
    action.scrollAnchorId && validAnchors.has(action.scrollAnchorId)
      ? action.scrollAnchorId
      : undefined;
  list.push({
    ...action,
    ...(sanitizedAnchor ? { scrollAnchorId: sanitizedAnchor } : { scrollAnchorId: undefined }),
  });
}

function isServerRecEligible(
  rec: PetServerRecommendation,
  ctx: PetContextDto | null,
  optedOut: boolean,
): boolean {
  if (!ctx) return false;
  if (rec.funnel === 'topup') {
    return !optedOut && ctx.wallet.enabled && ctx.wallet.topUpEnabled && canMinorTopUp(ctx);
  }
  if (rec.funnel === 'coin_duel') {
    return !optedOut && canRecommendPaidDuel(ctx);
  }
  if (rec.funnel === 'quiz_battle') {
    return ctx.duels.enabled;
  }
  if (rec.funnel === 'contest') {
    if (rec.route.startsWith('/tournament/')) {
      const slug = rec.route.slice('/tournament/'.length).split('/')[0];
      const match = ctx.competitions.featuredContests.find((c) => c.slug === slug);
      if (match && match.entryMode === 'PAID' && (optedOut || !canMinorPaidEntry(ctx))) return false;
    }
    return true;
  }
  if (rec.funnel === 'series_purchase') {
    return !optedOut || rec.route.includes('pricing=free');
  }
  if (rec.funnel === 'referral') {
    return !optedOut && ctx.referral.enabled;
  }
  return true;
}

function mapFunnelKind(funnel: PetFunnelGoal): PetContextualAssistantAction['kind'] {
  switch (funnel) {
    case 'topup':
    case 'referral':
      return 'wallet';
    case 'series_purchase':
      return 'store';
    case 'coin_duel':
    case 'quiz_battle':
    case 'contest':
      return 'compete';
    case 'practice':
    case 'retention':
      return 'learn';
    case 'onboarding':
    default:
      return 'guide';
  }
}

function mapRevenueTypeToFunnel(action: RevenueAction): PetFunnelGoal {
  if (action.funnel) return action.funnel;
  switch (action.type) {
    case 'topup':
      return 'topup';
    case 'contest_entry':
      return 'contest';
    case 'duel':
      return action.actionRoute.includes('tab=coin') || action.actionRoute.includes('tab=stake_duel') ? 'coin_duel' : 'quiz_battle';
    case 'series_purchase':
      return 'series_purchase';
    case 'referral':
      return 'referral';
    case 'retention':
      return 'retention';
    case 'cross_sell':
    default:
      return 'series_purchase';
  }
}

function buildQuickRepliesForFunnelContext(
  pageKey: string,
  subTab: string | undefined,
  ctx: PetContextDto | null,
  promosAllowed: boolean,
): PetContextualQuickReply[] {
  const replies: PetContextualQuickReply[] = [];
  const pushReply = (r: PetContextualQuickReply) => {
    if (replies.length < 3 && !replies.some((x) => x.id === r.id)) {
      replies.push(r);
    }
  };

  if (ctx?.duels.enabled) {
    if ((subTab === 'coin' || subTab === 'stake_duel') && canRecommendPaidDuel(ctx)) {
      const offer = ctx.duels.cheapestPaidOffer;
      pushReply({
        id: 'qr.coin_duel',
        labelEn: 'How Coin Battles work',
        labelHi: 'कॉइन बैटल कैसे काम करते हैं',
        replyEn: offer
          ? `Coin Battles match you 1v1 on timed questions. Entry starts at ${offer.entryCoins} Coins with a ${offer.prizeCoins} Coin prize pool. Your current balance is ${ctx.wallet.availableCoins} Coins.`
          : `Coin Battles match you 1v1 on timed questions using Coins from your wallet (${ctx.wallet.availableCoins} Coins available).`,
        replyHi: offer
          ? `कॉइन बैटल में 1v1 समयबद्ध प्रश्न होते हैं। प्रवेश ${offer.entryCoins} कॉइन से शुरू होता है और इनाम पूल ${offer.prizeCoins} कॉइन है। अभी आपके पास ${ctx.wallet.availableCoins} कॉइन हैं।`
          : `कॉइन बैटल में आप वॉलेट कॉइन से 1v1 मुकाबला खेलते हैं (उपलब्ध: ${ctx.wallet.availableCoins} कॉइन)।`,
        funnel: 'coin_duel',
        actionLabelEn:
          offer && ctx.wallet.availableCoins < offer.entryCoins && ctx.wallet.topUpEnabled && canMinorTopUp(ctx) && promosAllowed
            ? 'Top Up Coins'
            : 'See Coin Offers',
        actionLabelHi:
          offer && ctx.wallet.availableCoins < offer.entryCoins && ctx.wallet.topUpEnabled && canMinorTopUp(ctx) && promosAllowed
            ? 'कॉइन जोड़ें'
            : 'कॉइन ऑफर देखें',
        route:
          offer && ctx.wallet.availableCoins < offer.entryCoins && ctx.wallet.topUpEnabled && canMinorTopUp(ctx) && promosAllowed
            ? '/wallet/topup'
            : '/arena?tab=stake_duel',
        scrollAnchorId: 'coin.offers',
      });
    } else {
      pushReply({
        id: 'qr.quiz_battle',
        labelEn: 'Play 1v1 Quiz Battle',
        labelHi: '1v1 क्विज़ खेलें',
        replyEn: `Your 1v1 rating is ${ctx.duels.rating} (${ctx.duels.tierName}) with ${ctx.duels.wins} win(s). Free Elo battles boost speed without spending Coins!`,
        replyHi: `आपकी 1v1 रेटिंग ${ctx.duels.rating} (${ctx.duels.tierNameHi}) और ${ctx.duels.wins} जीत हैं। मुफ़्त ईएलओ मुकाबले बिना कॉइन खर्च किए गति बढ़ाते हैं!`,
        funnel: 'quiz_battle',
        actionLabelEn: 'Find 1v1 Match',
        actionLabelHi: '1v1 मैच खेलें',
        route: '/arena?tab=quiz_battle',
        subTab: 'duels',
        scrollAnchorId: 'duel.find',
      });
    }
  }

  const eligibleContests = getEligibleContests(ctx);
  if (eligibleContests[0]) {
    const c = eligibleContests[0];
    pushReply({
      id: 'qr.contest',
      labelEn: c.entryMode === 'FREE' ? 'Free Contest Prize Pool' : 'Upcoming Contest Rules',
      labelHi: c.entryMode === 'FREE' ? 'मुफ़्त प्रतियोगिता इनाम' : 'प्रतियोगिता नियम देखें',
      replyEn: `"${c.titleEn}" has ${c.questionCount} Qs in ${c.durationMinutes}m (${c.entryMode === 'FREE' ? 'Free entry' : `${c.entryCoins} Coins`}, prize pool ${c.prizePoolCoins} Coins).`,
      replyHi: `"${c.titleHi || c.titleEn}" में ${c.questionCount} प्रश्न (${c.durationMinutes} मिनट) हैं — प्रवेश: ${c.entryMode === 'FREE' ? 'मुफ़्त' : `${c.entryCoins} कॉइन`}, इनाम पूल: ${c.prizePoolCoins} कॉइन।`,
      funnel: 'contest',
      actionLabelEn: 'Open Contest',
      actionLabelHi: 'प्रतियोगिता खोलें',
      route: `/tournament/${c.slug}`,
    });
  }

  if (ctx && ctx.learning.mistakesCount > 0 && pageKey !== 'mistakes') {
    pushReply({
      id: 'qr.mistakes',
      labelEn: `Fix ${ctx.learning.mistakesCount} Mistakes`,
      labelHi: `${ctx.learning.mistakesCount} गलतियाँ सुधारें`,
      replyEn: `Reviewing your ${ctx.learning.mistakesCount} missed question(s) directly raises accuracy in mocks, contests, and 1v1 battles.`,
      replyHi: `अपने ${ctx.learning.mistakesCount} गलत प्रश्नों को सुधारने से मॉक टेस्ट, प्रतियोगिता और 1v1 मुकाबलों में सटीकता तुरंत बढ़ती है।`,
      funnel: 'practice',
      actionLabelEn: 'Fix Mistakes',
      actionLabelHi: 'गलतियाँ सुधारें',
      route: '/mistakes',
    });
  }

  if (promosAllowed && ctx?.wallet.enabled && ctx.wallet.topUpEnabled && canMinorTopUp(ctx)) {
    const pack = ctx.wallet.cheapestPack;
    pushReply({
      id: 'qr.coins_earn',
      labelEn: 'How to earn or top up Coins',
      labelHi: 'कॉइन कैसे कमाएँ या जोड़ें',
      replyEn: `You have ${ctx.wallet.earnedCoins} Earned Coins (redeemable for rewards) and ${ctx.wallet.purchasedCoins} Purchased Coins.${pack ? ` Packs start at ${formatRupees(pack.pricePaise)} for ${pack.coins + pack.bonusCoins} Coins.` : ''} Daily check-ins and referrals grant Earned Coins too.`,
      replyHi: `आपके पास ${ctx.wallet.earnedCoins} अर्जित कॉइन (इनाम के लिए) और ${ctx.wallet.purchasedCoins} खरीदे कॉइन हैं।${pack ? ` पैक ${formatRupees(pack.pricePaise)} (${pack.coins + pack.bonusCoins} कॉइन) से शुरू होते हैं।` : ''}`,
      funnel: 'topup',
      actionLabelEn: 'Coin Guide & Wallet',
      actionLabelHi: 'वॉलेट खोलें',
      route: '/wallet',
    });
  }

  if (ctx?.referral.enabled && promosAllowed) {
    pushReply({
      id: 'qr.referral',
      labelEn: 'Refer & Earn Bonus',
      labelHi: 'रेफ़र बोनस जानें',
      replyEn: `You have invited ${ctx.referral.totalFriends} friend(s).${ctx.referral.referrerSignupBonusCoins > 0 ? ` Qualified invites award ${ctx.referral.referrerSignupBonusCoins} Coins under active referral terms.` : ''}`,
      replyHi: `आपने ${ctx.referral.totalFriends} दोस्त आमंत्रित किए हैं।${ctx.referral.referrerSignupBonusCoins > 0 ? ` पात्र निमंत्रण पर ${ctx.referral.referrerSignupBonusCoins} कॉइन बोनस मिलता है।` : ''}`,
      funnel: 'referral',
      actionLabelEn: 'Invite Friends',
      actionLabelHi: 'दोस्तों को बुलाएँ',
      route: '/wallet/referral',
    });
  }

  return replies.slice(0, 3);
}

/**
 * Answers a student's quick question locally from verified FAQs, context balances,
 * contest rules, duel offerings, test series, or referrals before escalating to a support ticket.
 */
export function answerQuickSupportQuestion(
  question: string,
  ctx: PetContextDto | null,
  settings: PetConfig,
  currentRoute: string,
  hi: boolean,
  subTab?: string,
): PetQuickAnswerResult {
  const cleanQ = question.trim().toLowerCase();
  const normRoute = normalizePetRoute(currentRoute);
  const promosAllowed = Boolean(ctx?.promotionAuth?.authorized);
  const quickReplies = buildQuickRepliesForFunnelContext(
    resolvePetPageEntry(normRoute)?.pageKey ?? 'home',
    subTab,
    ctx,
    promosAllowed,
  );

  // 1. Match verified backend FAQs first by word overlap.
  const words = cleanQ.split(/[^a-z0-9\u0900-\u097f]+/i).filter((w) => w.length >= 3);
  if (ctx?.support.faqs?.length && words.length > 0) {
    let bestFaq: { faq: (typeof ctx.support.faqs)[number]; hits: number } | null = null;
    for (const faq of ctx.support.faqs) {
      const haystack = `${faq.questionEn} ${faq.questionHi ?? ''} ${faq.answerEn} ${faq.answerHi ?? ''}`.toLowerCase();
      const hits = words.reduce((acc, w) => acc + (haystack.includes(w) ? 1 : 0), 0);
      if (hits >= 2 && (!bestFaq || hits > bestFaq.hits)) {
        bestFaq = { faq, hits };
      }
    }
    if (bestFaq) {
      return {
        answered: true,
        text: hi ? bestFaq.faq.answerHi || bestFaq.faq.answerEn : bestFaq.faq.answerEn,
        actionLabel: hi ? 'सभी FAQs देखें' : 'All FAQs',
        actionRoute: '/support',
        secondaryLabel: hi ? 'सपोर्ट टिकट भेजें' : 'Contact Support',
        secondaryRoute: '/support/new',
        quickReplies,
      };
    }
  }

  // 2. Payment / Order troubleshooting.
  if (/\b(pay|payment|order|failed|refund|money|upi|receipt|पैसा|पेमेंट|भुगतान|ऑर्डर)\b/i.test(cleanQ)) {
    const pending = ctx?.commerce?.pendingOrFailedOrder;
    return {
      answered: true,
      text: pending
        ? hi
          ? `आपका ऑर्डर "${pending.descriptionEn}" (${pending.status}) लंबित/विफल है। ऑर्डर पेज पर रसीद जाँचें या सहायता टिकट भेजें।`
          : `Your order "${pending.descriptionEn}" is currently ${pending.status}. Inspect the receipt status or submit a payment ticket from the order screen.`
        : hi
          ? 'वॉलेट और ऑर्डर इतिहास में जाकर आप किसी भी लेन-देन की स्थिति व रसीद देख सकते हैं।'
          : 'You can inspect any payment receipt, retry status, or open a payment support ticket from Orders & Wallet.',
      actionLabel: pending ? (hi ? 'ऑर्डर खोलें' : 'Check Order') : hi ? 'ऑर्डर देखें' : 'View Orders',
      actionRoute: pending ? `/orders/${pending.id}` : '/orders',
      secondaryLabel: hi ? 'टिकट बनाएँ' : 'Open Ticket',
      secondaryRoute: '/support/new',
      quickReplies,
    };
  }

  // 3. Coin Duels / 1v1 Quiz Battles / Contests.
  if (/\b(coin duel|coin battle|duel|1v1|battle|match|elo|league|कॉइन बैटल|मुकाबला|1v1)\b/i.test(cleanQ)) {
    if (/\b(coin|paid|offer|entry|stake|कॉइन)\b/i.test(cleanQ) && canRecommendPaidDuel(ctx)) {
      const offer = ctx?.duels.cheapestPaidOffer;
      return {
        answered: true,
        text: offer
          ? hi
            ? `स्टेक ड्यूल ${offer.entryCoins} कॉइन से शुरू होते हैं (${offer.prizeCoins} कॉइन इनाम पूल)। आपका उपलब्ध बैलेंस ${ctx?.wallet.availableCoins ?? 0} कॉइन है।`
            : `Stake Duels start at ${offer.entryCoins} Coins (${offer.prizeCoins} Coins prize pool). You currently have ${ctx?.wallet.availableCoins ?? 0} Coins available.`
          : hi
            ? 'प्रतियोगिता के स्टेक ड्यूल टैब में उपलब्ध प्रवेश विकल्प चुनकर आप खेल सकते हैं।'
            : 'Open the Stake Duels tab in Compete to pick a room and format.',
        actionLabel: hi ? 'स्टेक ड्यूल खोलें' : 'Open Stake Duels',
        actionRoute: '/arena?tab=stake_duel',
        quickReplies,
      };
    }
    const ratingText = typeof ctx?.duels.rating === 'number' ? String(ctx.duels.rating) : '—';
    const tierTextEn = ctx?.duels.tierName ? ` (${ctx.duels.tierName})` : '';
    const tierTextHi = ctx?.duels.tierNameHi || ctx?.duels.tierName ? ` (${ctx?.duels.tierNameHi || ctx?.duels.tierName})` : '';
    return {
      answered: true,
      text: hi
        ? `ईएलओ 1v1 क्विज़ मुकाबलों में आपका स्तर ${ratingText}${tierTextHi} है। मुफ़्त 1v1 खेलकर आप लीग में आगे बढ़ सकते हैं।`
        : `Your 1v1 Elo rating is ${ratingText}${tierTextEn}. Play free 1v1 Quiz Battles anytime to improve speed and climb Leagues.`,
      actionLabel: hi ? '1v1 मुकाबले खोलें' : 'Play 1v1 Battle',
      actionRoute: '/arena?tab=quiz_battle',
      quickReplies,
    };
  }

  if (/\b(contest|tournament|prize|war|प्रतियोगिता|टूर्नामेंट|इनाम)\b/i.test(cleanQ)) {
    const fc = getEligibleContests(ctx)[0];
    return {
      answered: true,
      text: fc
        ? hi
          ? `लाइव/आगामी प्रतियोगिता "${fc.titleHi || fc.titleEn}" खुली है (${fc.entryMode === 'FREE' ? 'मुफ़्त' : `${fc.entryCoins} कॉइन`}, इनाम पूल ${fc.prizePoolCoins} कॉइन)।`
          : `"${fc.titleEn}" is open (${fc.entryMode === 'FREE' ? 'Free entry' : `${fc.entryCoins} Coins`}, prize pool ${fc.prizePoolCoins} Coins). Review rules before registering.`
        : hi
          ? 'प्रतियोगिता टैब में आप लाइव, आगामी और अपने पंजीकृत टेस्ट वॉर देख सकते हैं।'
          : 'Browse live and upcoming Test Wars, entry rules, and prize pools in the Compete tab.',
      actionLabel: fc ? (hi ? 'प्रतियोगिता देखें' : 'View Contest') : hi ? 'प्रतियोगिता खोलें' : 'Open Compete',
      actionRoute: fc ? `/tournament/${fc.slug}` : '/arena?tab=test_wars',
      quickReplies,
    };
  }

  // 4. Coins / Top-Up / Rewards / Referral.
  if (/\b(refer|referral|invite|code|friend|रेफ़र|आमंत्रित|कोड)\b/i.test(cleanQ) && ctx?.referral.enabled) {
    return {
      answered: true,
      text: hi
        ? `आपका रेफ़रल कोड ${ctx.referral.code || 'वॉलेट में उपलब्ध'} है। पात्र निमंत्रण पर ${ctx.referral.referrerSignupBonusCoins} कॉइन तक बोनस मिलता है।`
        : `Your referral code is ${ctx.referral.code || 'in your Wallet'}. Qualified invites award ${ctx.referral.referrerSignupBonusCoins} Coins under active referral rules.`,
      actionLabel: hi ? 'रेफ़रल पेज खोलें' : 'Open Referrals',
      actionRoute: '/wallet/referral',
      quickReplies,
    };
  }

  if (/\b(coin|topup|top-up|wallet|earn|redeem|reward|कॉइन|वॉलेट|टॉप-अप|इनाम)\b/i.test(cleanQ)) {
    const canTopUp = ctx?.wallet.topUpEnabled && canMinorTopUp(ctx);
    return {
      answered: true,
      text: hi
        ? `आपके वॉलेट में ${ctx?.wallet.availableCoins ?? 0} कॉइन हैं (${ctx?.wallet.earnedCoins ?? 0} अर्जित · ${ctx?.wallet.purchasedCoins ?? 0} खरीदे)। केवल अर्जित कॉइन इनाम में रिडीम होते हैं।`
        : `You have ${ctx?.wallet.availableCoins ?? 0} Coins (${ctx?.wallet.earnedCoins ?? 0} Earned · ${ctx?.wallet.purchasedCoins ?? 0} Purchased). Earned Coins redeem for rewards; Purchased Coins unlock contests and series.`,
      actionLabel: canTopUp ? (hi ? 'कॉइन पैक देखें' : 'Top Up Coins') : hi ? 'कॉइन गाइड' : 'Coin Guide',
      actionRoute: canTopUp ? '/wallet/topup' : '/wallet/guide',
      secondaryLabel: hi ? 'वॉलेट खोलें' : 'Open Wallet',
      secondaryRoute: '/wallet',
      quickReplies,
    };
  }

  // 5. Series / Practice / Mistakes.
  if (/\b(series|test|mock|mistake|analysis|score|discount|coupon|सीरीज़|टेस्ट|मॉक|गलती|छूट|कूपन)\b/i.test(cleanQ)) {
    const mistakes = ctx?.learning.mistakesCount ?? 0;
    if (mistakes > 0 && /\b(mistake|wrong|analysis|weak|accuracy|गलती|सटीकता)\b/i.test(cleanQ)) {
      return {
        answered: true,
        text: hi
          ? `आपके पास समीक्षा के लिए ${mistakes} गलत प्रश्न हैं (औसत सटीकता ${ctx?.learning.averageAccuracy ?? 0}%)। इन्हें हल करके स्कोर सुधारें।`
          : `You have ${mistakes} missed question(s) ready to review (avg accuracy ${ctx?.learning.averageAccuracy ?? 0}%).`,
        actionLabel: hi ? 'गलतियाँ सुधारें' : 'Fix Mistakes',
        actionRoute: '/mistakes',
        quickReplies,
      };
    }
    return {
      answered: true,
      text: hi
        ? 'स्टोर में अपनी परीक्षा की टेस्ट सीरीज़ देखें — कई सीरीज़ में मुफ़्त झलक पेपर और सक्रिय छूट भी उपलब्ध हैं।'
        : 'Browse exam-matched test series in Practice Store — check free sample papers and active discount deals before unlocking.',
      actionLabel: hi ? 'स्टोर खोलें' : 'Browse Store',
      actionRoute: '/store',
      quickReplies,
    };
  }

  // 6. Fallback to page knowledge if matched, else escalate cleanly to Support compose.
  const k = knowledgeForRoute(normRoute, settings, undefined, ctx?.support.ticketsEnabled ?? true);
  return {
    answered: false,
    text: k
      ? hi
        ? `${k.summaryHi} अपना प्रश्न सीधे सहायता टीम को भेजने के लिए नीचे दबाएँ।`
        : `${k.summaryEn} Tap below to send your question directly to Support.`
      : hi
        ? 'इस सवाल पर हमारी सहायता टीम आपकी मदद कर सकती है।'
        : 'Our support team can look into this for you right away.',
    quickReplies,
  };
}

/**
 * Generates contextual Arena micro-events across Contests, 1v1 Quiz Battles, Coin Duels, and Leagues.
 */
export function deriveArenaPageContextEvents(
  ctx: PetContextDto,
  settings: PetConfig,
  profile: PetBehaviorProfile | null,
  now = Date.now(),
  currentRoute = '/arena',
  subTab?: string,
): PetMicroEvent[] {
  if (!settings.recommendations || !settings.autonomyEnabled) return [];
  if (normalizePetRoute(currentRoute) !== '/arena') return [];
  const events: PetMicroEvent[] = [];

  const isStakeTab = subTab === 'coin' || subTab === 'stake_duel';
  const isQuizTab = subTab === 'duels' || subTab === 'quiz_battle';
  if (isStakeTab && canRecommendPaidDuel(ctx)) {
    const offer = ctx.duels.cheapestPaidOffer;
    if (offer && (!profile || !isCategoryCoolingDown(profile, 'revenue:coin_duel', 900_000, now))) {
      const earnedOnly = Boolean(ctx.duels.isEarnedOnly);
      const effectiveBal = earnedOnly ? ctx.wallet.earnedCoins : ctx.wallet.availableCoins;
      const shortfall = Math.max(0, offer.entryCoins - effectiveBal);
      const canTopUp = !earnedOnly && shortfall > 0 && ctx.wallet.topUpEnabled && canMinorTopUp(ctx);
      events.push({
        id: `arena:coin:${offer.id}`,
        ruleId: 'coin_duel_promoted',
        priority: 21,
        dedupeKey: `arena:coin:${offer.id}:${shortfall > 0 ? 'low' : 'ready'}`,
        createdAt: now,
        expiresAt: now + 3 * 60_000,
        animation: 'Pointing_Right',
        messageEn:
          shortfall > 0
            ? `"${offer.titleEn}" needs ${offer.entryCoins} ${earnedOnly ? 'Earned Coins' : 'Coins'} (${shortfall} more needed). ${canTopUp ? 'Top up Coins or earn via Test Wars & Referrals.' : 'Play Quiz Battles or Test Wars to build earned coins!'}`
            : `"${offer.titleEn}" is open at ${offer.entryCoins} Coins with a ${offer.prizeCoins} Coin reward (${effectiveBal} Coins ready).`,
        messageHi:
          shortfall > 0
            ? `"${offer.titleHi || offer.titleEn}" के लिए ${offer.entryCoins} कॉइन चाहिए (${shortfall} और आवश्यक)। ${canTopUp ? 'टॉप-अप करें या टेस्ट वॉर्स व रेफ़रल से कॉइन पाएँ।' : 'क्विज़ बैटल या टेस्ट वॉर्स खेलकर अर्जित कॉइन बढ़ाएँ!'}`
            : `"${offer.titleHi || offer.titleEn}" ${offer.entryCoins} कॉइन में खुला है (इनाम ${offer.prizeCoins} कॉइन)।`,
        actionLabelEn: shortfall > 0 && canTopUp ? 'Top Up Coins' : 'View Stake Duels',
        actionLabelHi: shortfall > 0 && canTopUp ? 'कॉइन जोड़ें' : 'स्टेक ड्यूल देखें',
        actionRoute: shortfall > 0 && canTopUp ? '/wallet/topup' : '/arena?tab=stake_duel',
        scrollAnchorId: 'coin.offers',
        dismissCategory: 'revenue:coin_duel',
        trackClickEvent: 'duel_clicked',
      });
    }
  } else if (isQuizTab && ctx.duels.enabled) {
    if (!profile || !isCategoryCoolingDown(profile, 'quiz_battle_promoted', 900_000, now)) {
      events.push({
        id: 'arena:duels:match',
        ruleId: 'quiz_battle_promoted',
        priority: 19,
        dedupeKey: `arena:duels:match:${ctx.duels.rating}`,
        createdAt: now,
        expiresAt: now + 3 * 60_000,
        animation: 'Pointing_Left',
        messageEn: `Ready for a fast 1v1 Quiz Battle? Your rating is ${ctx.duels.rating} (${ctx.duels.tierName}) — pick an exam and match in seconds.`,
        messageHi: `तेज़ 1v1 क्विज़ मुकाबले के लिए तैयार हैं? आपकी रेटिंग ${ctx.duels.rating} (${ctx.duels.tierNameHi}) है — परीक्षा चुनें और तुरंत खेलें।`,
        actionLabelEn: 'Find 1v1 Match',
        actionLabelHi: '1v1 मैच खेलें',
        actionRoute: '/arena?tab=quiz_battle',
        scrollAnchorId: 'duel.find',
        dismissCategory: 'quiz_battle_promoted',
        trackClickEvent: 'duel_clicked',
      });
    }
  }

  return events;
}

/**
 * Builds a clean, consent-respecting, funnel-aware contextual assistant card (`summaryEn`, `summaryHi`,
 * `1–3` verified eligible actions, and interactive `quickReplies`) tailored to current route & sub-tab.
 */
export function buildContextualAssistantView(
  path: string,
  ctx: PetContextDto | null,
  profile: PetBehaviorProfile | null | undefined,
  settings: PetConfig,
  prefs: Partial<PetPreferences> | null | undefined,
  hi: boolean,
  options?: PetAssistantBuildOptions,
): PetContextualAssistantView {
  const normPath = normalizePetRoute(path);
  const subTab = options?.subTab ?? extractSubTabFromPath(path);
  const pageEntry = resolvePetPageEntry(normPath);
  const routeMode = petRouteMode(normPath);
  const normSub = (raw?: string | null) => {
    const v = (raw ?? '').toLowerCase();
    if (v === 'coin' || v === 'stake_duel' || v === 'stake') return 'stake_duel';
    if (v === 'duels' || v === 'quiz_battle') return 'quiz_battle';
    if (v === 'tournaments' || v === 'test_wars') return 'test_wars';
    if (v === 'leagues' || v === 'leaderboard') return 'leaderboard';
    return v;
  };
  const validAnchors = new Set(
    (pageEntry?.anchors ?? [])
      .filter((a) => !a.subTab || !subTab || normSub(a.subTab) === normSub(subTab))
      .map((a) => a.id),
  );

  if (routeMode === 'blocked' || petProtectedRoute(normPath)) {
    return {
      summaryEn: 'Focus mode is active on this screen.',
      summaryHi: 'इस स्क्रीन पर एकाग्रता मोड सक्रिय है।',
      actions: [],
      quickReplies: [],
    };
  }

  const optedOut = Boolean(prefs?.promotionsDisabled);
  const personalized = prefs?.personalizationConsent !== false;
  const promosAllowed =
    !optedOut &&
    settings.promotionsEnabled &&
    Boolean(ctx?.promotionAuth?.authorized) &&
    ctx?.promotionAuth?.cohort !== 'control' &&
    !(ctx?.support.openTicketsCount && ctx.support.openTicketsCount > 0);

  const actions: PetContextualAssistantAction[] = [];

  if (routeMode === 'quiet_help_only') {
    const titleEn = pageEntry?.titleEn ?? 'Current Step';
    const titleHi = pageEntry?.titleHi ?? 'वर्तमान चरण';
    const firstAnchor = pageEntry?.anchors[0]?.id;

    if (ctx?.commerce?.pendingOrFailedOrder && normPath.startsWith('/orders')) {
      const o = ctx.commerce.pendingOrFailedOrder;
      addActionIfValid(
        actions,
        {
          id: 'ctx.order_status',
          labelEn: 'Check Status',
          labelHi: 'स्थिति जाँचें',
          scrollAnchorId: 'order.status',
          kind: 'wallet',
        },
        validAnchors,
      );
      if (o.status === 'FAILED' && ctx.support.ticketsEnabled) {
        addActionIfValid(
          actions,
          {
            id: 'ctx.support',
            labelEn: 'Get Support',
            labelHi: 'सहायता लें',
            route: '/support/new',
            kind: 'support',
          },
          validAnchors,
        );
      }
    } else if (firstAnchor) {
      addActionIfValid(
        actions,
        {
          id: 'ctx.guide',
          labelEn: 'Page Overview',
          labelHi: 'पेज जानकारी',
          scrollAnchorId: firstAnchor,
          kind: 'guide',
        },
        validAnchors,
      );
    }

    if (ctx?.support.ticketsEnabled !== false && !normPath.startsWith('/support')) {
      addActionIfValid(
        actions,
        {
          id: 'ctx.support',
          labelEn: 'Help & Support',
          labelHi: 'मदद और सहायता',
          route: '/support',
          kind: 'support',
        },
        validAnchors,
      );
    }

    const knowledge = knowledgeForRoute(normPath, settings, undefined, ctx?.support.ticketsEnabled ?? true);
    return {
      summaryEn: knowledge?.summaryEn ?? `${titleEn}: review all details carefully before confirming.`,
      summaryHi: knowledge?.summaryHi ?? `${titleHi}: पुष्टि करने से पहले सभी विवरण ध्यान से जाँचें।`,
      actions: actions.slice(0, 3),
      quickReplies: [],
    };
  }

  const pageKey = pageEntry?.pageKey ?? 'home';
  const eligibleContests = getEligibleContests(ctx);
  const ownedIds = new Set(ctx?.commerce?.ownedSeriesIds ?? []);
  const unownedSeries = (ctx?.commerce?.recommendedSeries ?? []).filter((s) => !ownedIds.has(s.id));
  const now = Date.now();
  const liveEvents = getLiveDiscountEvents(ctx, now);

  let summaryEn = '';
  let summaryHi = '';
  let subTabLabelEn: string | undefined;
  let subTabLabelHi: string | undefined;

  if (pageKey === 'practice') {
    const isBrowse = subTab === 'browse' || options?.viewState === 'browse';
    subTabLabelEn = isBrowse ? 'Browse Catalog' : 'Marketplace';
    subTabLabelHi = isBrowse ? 'पूरा कैटलॉग' : 'मार्केटप्लेस';

    if (isBrowse) {
      summaryEn = `Browse mode: compare series by exam, free sample availability, or Coin balance (${ctx?.wallet.availableCoins ?? 0} Coins).`;
      summaryHi = `कैटलॉग मोड: परीक्षा, मुफ़्त झलक और कॉइन बैलेंस (${ctx?.wallet.availableCoins ?? 0} कॉइन) के अनुसार सीरीज़ तुलना करें।`;
    } else if (promosAllowed && liveEvents.length > 0) {
      const ev = liveEvents[0];
      const cdEn = formatRealCountdown(ev.endsAt, now, false);
      const cdHi = formatRealCountdown(ev.endsAt, now, true);
      summaryEn = `Marketplace · Active discount: "${ev.titleEn}"${cdEn ? ` (${cdEn} left)` : ''}. Try free preview tests or unlock within ${ctx?.wallet.availableCoins ?? 0} Coins.`;
      summaryHi = `मार्केटप्लेस · सक्रिय छूट: "${ev.titleHi || ev.titleEn}"${cdHi ? ` (${cdHi} शेष)` : ''}। मुफ़्त सैंपल आज़माएँ या ${ctx?.wallet.availableCoins ?? 0} कॉइन में अनलॉक करें।`;
    } else {
      const examLabelEn = ctx?.user.examNames[0]?.en;
      const examLabelHi = ctx?.user.examNames[0]?.hi || examLabelEn;
      summaryEn = examLabelEn
        ? `Marketplace · ${examLabelEn} mock series (${ctx?.wallet.availableCoins ?? 0} Coins available). Try free preview papers first.`
        : `Marketplace · Browse mock series by exam (${ctx?.wallet.availableCoins ?? 0} Coins available) and start with free preview tests.`;
      summaryHi = examLabelHi
        ? `मार्केटप्लेस · ${examLabelHi} मॉक सीरीज़ (${ctx?.wallet.availableCoins ?? 0} कॉइन उपलब्ध)। पहले मुफ़्त झलक टेस्ट आज़माएँ।`
        : `मार्केटप्लेस · अपनी परीक्षा की मॉक सीरीज़ देखें (${ctx?.wallet.availableCoins ?? 0} कॉइन उपलब्ध) और मुफ़्त झलक से शुरू करें।`;
    }

    const freeSampleSeries = unownedSeries.find((s) => s.freeTestCount > 0) ?? unownedSeries[0];
    if (freeSampleSeries) {
      addActionIfValid(
        actions,
        {
          id: 'store.sample',
          titleEn: freeSampleSeries.titleEn,
          titleHi: freeSampleSeries.titleHi || freeSampleSeries.titleEn,
          detailEn: `${freeSampleSeries.totalTests} tests${freeSampleSeries.freeTestCount > 0 ? ` · ${freeSampleSeries.freeTestCount} free preview` : ''}`,
          detailHi: `${freeSampleSeries.totalTests} टेस्ट${freeSampleSeries.freeTestCount > 0 ? ` · ${freeSampleSeries.freeTestCount} मुफ़्त झलक` : ''}`,
          badgeEn: freeSampleSeries.priceCoins === 0 ? 'Free' : `${freeSampleSeries.priceCoins} Coins`,
          badgeHi: freeSampleSeries.priceCoins === 0 ? 'मुफ़्त' : `${freeSampleSeries.priceCoins} कॉइन`,
          labelEn: freeSampleSeries.freeTestCount > 0 ? 'Try Free Sample' : 'View Series',
          labelHi: freeSampleSeries.freeTestCount > 0 ? 'मुफ़्त सैंपल आज़माएँ' : 'सीरीज़ देखें',
          route: `/series/${freeSampleSeries.slug}`,
          scrollAnchorId: 'store.recommended',
          funnel: 'series_purchase',
          kind: 'learn',
        },
        validAnchors,
      );
    }

    if (promosAllowed && liveEvents.length > 0) {
      addActionIfValid(
        actions,
        {
          id: 'store.deals',
          titleEn: liveEvents[0].titleEn,
          titleHi: liveEvents[0].titleHi || liveEvents[0].titleEn,
          detailEn: 'Filtered to live discounted test series.',
          detailHi: 'सक्रिय छूट वाली टेस्ट सीरीज़ देखें।',
          labelEn: 'Discounted Series',
          labelHi: 'छूट वाली सीरीज़',
          route: '/store?pricing=discounted',
          scrollAnchorId: 'store.events',
          funnel: 'series_purchase',
          kind: 'store',
        },
        validAnchors,
      );
    }

    if (
      promosAllowed &&
      ctx?.wallet.topUpEnabled &&
      canMinorTopUp(ctx) &&
      unownedSeries[0] &&
      unownedSeries[0].priceCoins > ctx.wallet.availableCoins
    ) {
      const need = unownedSeries[0].priceCoins - ctx.wallet.availableCoins;
      addActionIfValid(
        actions,
        {
          id: 'store.topup_bridge',
          titleEn: `Need ${need} more Coins`,
          titleHi: `${need} और कॉइन चाहिए`,
          detailEn: `Top up to unlock "${unownedSeries[0].titleEn}".`,
          detailHi: `"${unownedSeries[0].titleHi || unownedSeries[0].titleEn}" अनलॉक करने के लिए कॉइन जोड़ें।`,
          labelEn: 'Top Up Coins',
          labelHi: 'कॉइन जोड़ें',
          route: '/wallet/topup',
          funnel: 'topup',
          kind: 'wallet',
        },
        validAnchors,
      );
    }

    addActionIfValid(
      actions,
      {
        id: 'store.free',
        titleEn: 'Free Practice Series',
        titleHi: 'निःशुल्क अभ्यास सीरीज़',
        labelEn: 'Free Practice',
        labelHi: 'निःशुल्क अभ्यास',
        route: '/store?pricing=free',
        scrollAnchorId: 'store.free',
        funnel: 'practice',
        kind: 'learn',
      },
      validAnchors,
    );
  } else if (pageKey === 'series_detail') {
    const slug = normPath.slice('/series/'.length);
    const matched = unownedSeries.find((s) => s.slug === slug);
    summaryEn = matched
      ? `"${matched.titleEn}" (${matched.totalTests} tests${matched.freeTestCount > 0 ? `, ${matched.freeTestCount} free preview` : ''}). Balance: ${ctx?.wallet.availableCoins ?? 0} Coins.`
      : 'Inspect mock counts, validity, free preview papers, and student reviews on this page.';
    summaryHi = matched
      ? `"${matched.titleHi || matched.titleEn}" (${matched.totalTests} टेस्ट${matched.freeTestCount > 0 ? `, ${matched.freeTestCount} मुफ़्त झलक` : ''})। बैलेंस: ${ctx?.wallet.availableCoins ?? 0} कॉइन।`
      : 'इस पेज पर मॉक संख्या, वैधता, मुफ़्त झलक पेपर और छात्र समीक्षाएँ देखें।';

    addActionIfValid(
      actions,
      {
        id: 'series.tests',
        titleEn: 'Try Sample & Mock Papers',
        titleHi: 'सैंपल व मॉक पेपर आज़माएँ',
        labelEn: 'View Mock Papers',
        labelHi: 'मॉक पेपर देखें',
        scrollAnchorId: 'series.tests',
        funnel: 'practice',
        kind: 'learn',
      },
      validAnchors,
    );
    if (
      matched &&
      ctx &&
      matched.priceCoins > ctx.wallet.availableCoins &&
      promosAllowed &&
      ctx.wallet.topUpEnabled &&
      canMinorTopUp(ctx)
    ) {
      const need = matched.priceCoins - ctx.wallet.availableCoins;
      addActionIfValid(
        actions,
        {
          id: 'series.topup',
          titleEn: `Top Up ${need}+ Coins`,
          titleHi: `${need}+ कॉइन जोड़ें`,
          detailEn: 'Compare Coin packs to unlock this full test series.',
          detailHi: 'पूरी टेस्ट सीरीज़ अनलॉक करने के लिए कॉइन पैक देखें।',
          labelEn: 'Top Up Coins',
          labelHi: 'कॉइन जोड़ें',
          route: '/wallet/topup',
          funnel: 'topup',
          kind: 'wallet',
        },
        validAnchors,
      );
    } else {
      addActionIfValid(
        actions,
        {
          id: promosAllowed ? 'series.pricing' : 'series.reviews',
          titleEn: promosAllowed ? 'Pricing & Coupon Options' : 'Student Reviews',
          titleHi: promosAllowed ? 'मूल्य व कूपन विकल्प' : 'छात्र समीक्षाएँ',
          labelEn: promosAllowed ? 'Check Pricing' : 'Student Reviews',
          labelHi: promosAllowed ? 'मूल्य देखें' : 'छात्र समीक्षाएँ',
          scrollAnchorId: promosAllowed ? 'series.purchase' : 'series.reviews',
          funnel: 'series_purchase',
          kind: promosAllowed ? 'store' : 'guide',
        },
        validAnchors,
      );
    }
  } else if (pageKey === 'arena' || pageKey === 'contest_detail' || pageKey === 'contest_results') {
    const nextReg = ctx?.competitions.upcomingRegistered[0];
    const openEligible = eligibleContests[0];
    if (pageKey === 'contest_detail') {
      summaryEn = 'Review eligibility criteria, entry fee, negative marking, and prize rules before registering.';
      summaryHi = 'पंजीकरण से पहले पात्रता, प्रवेश शुल्क, नेगेटिव मार्किंग और इनाम नियम ध्यान से देखें।';
      addActionIfValid(
        actions,
        { id: 'contest.rules', labelEn: 'Eligibility & Rules', labelHi: 'पात्रता व नियम', scrollAnchorId: 'contest.rules', funnel: 'contest', kind: 'compete' },
        validAnchors,
      );
      addActionIfValid(
        actions,
        { id: 'contest.prizes', labelEn: 'Prize Table', labelHi: 'इनाम तालिका', scrollAnchorId: 'contest.prizes', funnel: 'contest', kind: 'guide' },
        validAnchors,
      );
    } else if (pageKey === 'contest_results') {
      summaryEn = 'Review your rank, percentile, and payout status, then inspect missed questions or challenge 1v1.';
      summaryHi = 'अपनी रैंक, पर्सेंटाइल और इनाम स्थिति देखें, और सुधार के लिए गलतियों की समीक्षा करें या 1v1 खेलें।';
      addActionIfValid(
        actions,
        { id: 'ranking.summary', labelEn: 'Rank Summary', labelHi: 'रैंक सारांश', scrollAnchorId: 'ranking.summary', kind: 'review' },
        validAnchors,
      );
      addActionIfValid(
        actions,
        { id: 'ranking.mistakes', labelEn: 'Fix Mistakes', labelHi: 'गलतियाँ सुधारें', route: '/mistakes', funnel: 'practice', kind: 'review' },
        validAnchors,
      );
      if (ctx?.duels.enabled) {
        addActionIfValid(
          actions,
          { id: 'ranking.duel', labelEn: 'Play 1v1 Battle', labelHi: '1v1 मुकाबला', route: '/arena?tab=quiz_battle', funnel: 'quiz_battle', kind: 'compete' },
          validAnchors,
        );
      }
    } else if (subTab === 'coin' || subTab === 'stake_duel') {
      subTabLabelEn = 'Stake Duels';
      subTabLabelHi = 'स्टेक ड्यूल';
      const offer = ctx?.duels.cheapestPaidOffer;
      const balance = ctx?.wallet.availableCoins ?? 0;
      const eligibleCoin = canRecommendPaidDuel(ctx);
      if (!eligibleCoin) {
        summaryEn =
          (hi ? ctx?.duels.paidIneligibleReasonHi : ctx?.duels.paidIneligibleReasonEn) ??
          'Coin Battles are currently restricted for your account. Free 1v1 Quiz Battles & eligible Contests remain open!';
        summaryHi =
          ctx?.duels.paidIneligibleReasonHi ??
          'आपके खाते के लिए कॉइन बैटल अभी सीमित हैं। मुफ़्त 1v1 क्विज़ मुकाबले और पात्र प्रतियोगिताएँ खुली हैं!';
      } else if (offer) {
        const shortfall = Math.max(0, offer.entryCoins - balance);
        summaryEn =
          shortfall > 0
            ? `Coin Battles · Entry starts at ${offer.entryCoins} Coins (${offer.prizeCoins} Coins prize pool). You need ${shortfall} more Coins.`
            : `Coin Battles · "${offer.titleEn}" (${offer.entryCoins} Coins → ${offer.prizeCoins} Coins pool). Wallet ready: ${balance} Coins.`;
        summaryHi =
          shortfall > 0
            ? `कॉइन बैटल · प्रवेश ${offer.entryCoins} कॉइन से (${offer.prizeCoins} कॉइन पूल)। आपको ${shortfall} और कॉइन चाहिए।`
            : `कॉइन बैटल · "${offer.titleHi || offer.titleEn}" (${offer.entryCoins} कॉइन → ${offer.prizeCoins} कॉइन पूल)। बैलेंस तैयार: ${balance} कॉइन।`;

        if (shortfall > 0 && promosAllowed && ctx?.wallet.topUpEnabled && canMinorTopUp(ctx)) {
          addActionIfValid(
            actions,
            {
              id: 'coin.topup',
              titleEn: `Need ${shortfall} more Coins`,
              titleHi: `${shortfall} और कॉइन चाहिए`,
              detailEn: 'Top up Coins to enter this Coin Battle tier.',
              detailHi: 'इस कॉइन बैटल में प्रवेश के लिए कॉइन जोड़ें।',
              labelEn: 'Top Up Coins',
              labelHi: 'कॉइन जोड़ें',
              route: '/wallet/topup',
              funnel: 'topup',
              kind: 'wallet',
            },
            validAnchors,
          );
        }
        addActionIfValid(
          actions,
          {
            id: 'coin.offers',
            titleEn: offer.titleEn,
            titleHi: offer.titleHi || offer.titleEn,
            badgeEn: `${offer.entryCoins} Coins`,
            badgeHi: `${offer.entryCoins} कॉइन`,
            detailEn: `Prize pool: ${offer.prizeCoins} Coins · ${offer.questionCount} Qs`,
            detailHi: `इनाम पूल: ${offer.prizeCoins} कॉइन · ${offer.questionCount} प्रश्न`,
            labelEn: 'Inspect Offers',
            labelHi: 'ऑफ़र देखें',
            scrollAnchorId: 'coin.offers',
            funnel: 'coin_duel',
            kind: 'compete',
          },
          validAnchors,
        );
      } else {
        summaryEn = `Coin Battles · Available balance: ${balance} Coins. Select an entry tier below.`;
        summaryHi = `कॉइन बैटल · उपलब्ध बैलेंस: ${balance} कॉइन। नीचे प्रवेश विकल्प चुनें।`;
      }
      if (ctx?.duels.enabled) {
        addActionIfValid(
          actions,
          {
            id: 'coin.to_duels',
            titleEn: 'Warm Up in Free 1v1',
            titleHi: 'मुफ़्त 1v1 में अभ्यास करें',
            labelEn: '1v1 Quiz Battles',
            labelHi: '1v1 क्विज़ मुकाबले',
            route: '/arena?tab=quiz_battle',
            subTab: 'duels',
            funnel: 'quiz_battle',
            kind: 'compete',
          },
          validAnchors,
        );
      }
    } else if (subTab === 'duels' || subTab === 'quiz_battle') {
      subTabLabelEn = '1v1 Quiz Battles';
      subTabLabelHi = '1v1 क्विज़ मुकाबले';
      const rating = typeof ctx?.duels.rating === 'number' ? String(ctx.duels.rating) : '—';
      const tierEn = ctx?.duels.tierName ? ` (${ctx.duels.tierName})` : '';
      const tierHi = ctx?.duels.tierNameHi || ctx?.duels.tierName ? ` (${ctx?.duels.tierNameHi || ctx?.duels.tierName})` : '';
      const invites = ctx?.duels.pendingFriendInvites ?? 0;
      summaryEn = `1v1 Quiz Battles · Elo ${rating}${tierEn}${invites > 0 ? ` · ${invites} friend invite(s) waiting` : ''}. Match live or challenge a friend.`;
      summaryHi = `1v1 क्विज़ मुकाबले · ईएलओ ${rating}${tierHi}${invites > 0 ? ` · ${invites} मित्र चुनौती प्रतीक्षित` : ''}। लाइव खेलें या दोस्त को चुनौती दें।`;

      addActionIfValid(
        actions,
        {
          id: 'duel.find',
          titleEn: 'Quick 1v1 Matchmaking',
          titleHi: 'तुरंत 1v1 मैचमेकिंग',
          labelEn: 'Find 1v1 Match',
          labelHi: '1v1 मैच खोजें',
          scrollAnchorId: 'duel.find',
          funnel: 'quiz_battle',
          kind: 'compete',
        },
        validAnchors,
      );
      if (canRecommendPaidDuel(ctx) && promosAllowed) {
        addActionIfValid(
          actions,
          {
            id: 'duel.to_coin',
            titleEn: 'Play Coin Battles',
            titleHi: 'कॉइन बैटल खेलें',
            detailEn: ctx?.duels.cheapestPaidOffer
              ? `Entry from ${ctx.duels.cheapestPaidOffer.entryCoins} Coins · ${ctx.duels.cheapestPaidOffer.prizeCoins} Coin pool`
              : undefined,
            detailHi: ctx?.duels.cheapestPaidOffer
              ? `${ctx.duels.cheapestPaidOffer.entryCoins} कॉइन से प्रवेश · ${ctx.duels.cheapestPaidOffer.prizeCoins} कॉइन पूल`
              : undefined,
            labelEn: 'Switch to Coin Battles',
            labelHi: 'कॉइन बैटल देखें',
            route: '/arena?tab=stake_duel',
            subTab: 'coin',
            funnel: 'coin_duel',
            kind: 'compete',
          },
          validAnchors,
        );
      }
      if ((ctx?.learning.mistakesCount ?? 0) > 0) {
        addActionIfValid(
          actions,
          {
            id: 'duel.mistakes',
            titleEn: 'Sharpen Accuracy First',
            titleHi: 'पहले सटीकता तेज़ करें',
            labelEn: 'Fix Mistakes',
            labelHi: 'गलतियाँ सुधारें',
            route: '/mistakes',
            funnel: 'practice',
            kind: 'review',
          },
          validAnchors,
        );
      }
    } else if (subTab === 'leagues' || subTab === 'leaderboard') {
      subTabLabelEn = 'Leaderboard';
      subTabLabelHi = 'लीडरबोर्ड';
      const leagueRating = typeof ctx?.duels.rating === 'number' ? String(ctx.duels.rating) : '—';
      const leagueTierEn = ctx?.duels.tierName ? `${ctx.duels.tierName} tier · ` : '';
      const leagueTierHi = ctx?.duels.tierNameHi || ctx?.duels.tierName ? `${ctx?.duels.tierNameHi || ctx?.duels.tierName} स्तर · ` : '';
      summaryEn = `Leaderboard · ${leagueTierEn}${leagueRating} Elo. Win 1v1 Quiz Battles to climb weekly rankings.`;
      summaryHi = `लीडरबोर्ड · ${leagueTierHi}${leagueRating} ईएलओ। साप्ताहिक रैंक बढ़ाने के लिए 1v1 मुकाबले जीतें।`;
      addActionIfValid(
        actions,
        {
          id: 'league.duel',
          labelEn: 'Play 1v1 Battle',
          labelHi: '1v1 मुकाबला खेलें',
          route: '/arena?tab=quiz_battle',
          subTab: 'duels',
          funnel: 'quiz_battle',
          kind: 'compete',
        },
        validAnchors,
      );
      addActionIfValid(
        actions,
        {
          id: 'league.contests',
          labelEn: 'Browse Contests',
          labelHi: 'प्रतियोगिताएँ देखें',
          route: '/arena?tab=test_wars',
          subTab: 'tournaments',
          funnel: 'contest',
          kind: 'compete',
        },
        validAnchors,
      );
    } else {
      subTabLabelEn = 'Contests';
      subTabLabelHi = 'प्रतियोगिताएँ';
      summaryEn = nextReg
        ? `Contests · Registered "${nextReg.titleEn}" starts in ${nextReg.minutesUntilStart}m.`
        : openEligible
          ? `Contests · "${openEligible.titleEn}" is open (${openEligible.entryMode === 'FREE' ? 'Free entry' : `${openEligible.entryCoins} Coins`}, ${openEligible.prizePoolCoins} Coins pool).`
          : `Test Wars · ${ctx?.competitions.liveCount ?? 0} live and ${ctx?.competitions.upcomingCount ?? 0} upcoming.${typeof ctx?.duels.rating === 'number' ? ` Try 1v1 Quiz Battles (${ctx.duels.rating} Elo) anytime.` : ''}`;
      summaryHi = nextReg
        ? `प्रतियोगिताएँ · पंजीकृत "${nextReg.titleHi || nextReg.titleEn}" ${nextReg.minutesUntilStart} मिनट में शुरू होगी।`
        : openEligible
          ? `प्रतियोगिताएँ · "${openEligible.titleHi || openEligible.titleEn}" खुली है (${openEligible.entryMode === 'FREE' ? 'मुफ़्त प्रवेश' : `${openEligible.entryCoins} कॉइन`}, ${openEligible.prizePoolCoins} कॉइन पूल)।`
          : `टेस्ट वॉर · ${ctx?.competitions.liveCount ?? 0} लाइव और ${ctx?.competitions.upcomingCount ?? 0} आगामी।${typeof ctx?.duels.rating === 'number' ? ` कभी भी 1v1 क्विज़ खेलें (${ctx.duels.rating} ईएलओ)।` : ''}`;

      if (nextReg || openEligible) {
        const slug = (nextReg ?? openEligible)!.slug;
        const c = openEligible;
        addActionIfValid(
          actions,
          {
            id: 'arena.contest',
            titleEn: (nextReg ?? openEligible)!.titleEn,
            titleHi: (nextReg ?? openEligible)!.titleHi || (nextReg ?? openEligible)!.titleEn,
            badgeEn: c ? (c.entryMode === 'FREE' ? 'Free' : `${c.entryCoins} Coins`) : `${nextReg!.minutesUntilStart}m`,
            badgeHi: c ? (c.entryMode === 'FREE' ? 'मुफ़्त' : `${c.entryCoins} कॉइन`) : `${nextReg!.minutesUntilStart} मि`,
            labelEn: 'View Contest',
            labelHi: 'प्रतियोगिता देखें',
            route: `/tournament/${slug}`,
            funnel: 'contest',
            kind: 'compete',
          },
          validAnchors,
        );
      }
      if (ctx?.duels.enabled) {
        addActionIfValid(
          actions,
          {
            id: 'arena.duel',
            titleEn: 'Play 1v1 Quiz Battle',
            titleHi: '1v1 क्विज़ मुकाबला खेलें',
            labelEn: '1v1 Battles',
            labelHi: '1v1 मुकाबले',
            route: '/arena?tab=quiz_battle',
            subTab: 'duels',
            funnel: 'quiz_battle',
            kind: 'compete',
          },
          validAnchors,
        );
      }
      if (canRecommendPaidDuel(ctx) && promosAllowed) {
        addActionIfValid(
          actions,
          {
            id: 'arena.coin',
            titleEn: 'Coin Battles',
            titleHi: 'कॉइन बैटल',
            labelEn: 'Coin Battles',
            labelHi: 'कॉइन बैटल',
            route: '/arena?tab=stake_duel',
            subTab: 'coin',
            funnel: 'coin_duel',
            kind: 'compete',
          },
          validAnchors,
        );
      }
    }
  } else if (pageKey.startsWith('wallet') || pageKey === 'orders') {
    const coins = ctx?.wallet.availableCoins ?? 0;
    const earned = ctx?.wallet.earnedCoins ?? 0;
    const purchased = ctx?.wallet.purchasedCoins ?? 0;
    const nextReward = ctx?.commerce?.nextReward;
    if (pageKey === 'wallet_referral' && ctx?.referral.enabled) {
      const pending = ctx.referral.pendingFriends ?? 0;
      const bonus = ctx.referral.referrerSignupBonusCoins;
      summaryEn = `Friends invited: ${ctx.referral.totalFriends}${pending > 0 ? ` (${pending} pending)` : ''}.${bonus > 0 ? ` Referrer bonus: ${bonus} Coins on qualifying invites.` : ''}${ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed ? ' You can also claim an invite code below.' : ''}`;
      summaryHi = `आमंत्रित मित्र: ${ctx.referral.totalFriends}${pending > 0 ? ` (${pending} लंबित)` : ''}।${bonus > 0 ? ` योग्य निमंत्रण पर रेफ़रल बोनस: ${bonus} कॉइन।` : ''}${ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed ? ' नीचे इनवाइट कोड भी जोड़ सकते हैं।' : ''}`;
      addActionIfValid(
        actions,
        { id: 'ref.rules', labelEn: 'Qualifying Rules', labelHi: 'पात्रता नियम', scrollAnchorId: 'referral.howItWorks', funnel: 'referral', kind: 'guide' },
        validAnchors,
      );
      if (ctx.referral.canClaimInviteCode && !ctx.user.referredByClaimed) {
        addActionIfValid(
          actions,
          { id: 'ref.claim', labelEn: 'Claim Invite Code', labelHi: 'कोड दर्ज करें', scrollAnchorId: 'referral.claim', funnel: 'referral', kind: 'wallet' },
          validAnchors,
        );
      }
    } else if (ctx && nextReward) {
      const { allowsPurchased, need, canTopUp } = resolveRewardBalance(nextReward, ctx);
      summaryEn = `Balance: ${coins} Coins (${earned} earned, ${purchased} purchased). Next reward "${nextReward.titleEn}" needs ${need} more ${allowsPurchased ? 'Coins' : 'Earned Coins'}.`;
      summaryHi = `बैलेंस: ${coins} कॉइन (${earned} अर्जित, ${purchased} खरीदे)। अगला इनाम "${nextReward.titleHi || nextReward.titleEn}" के लिए ${need} और ${allowsPurchased ? 'कॉइन' : 'अर्जित कॉइन'} चाहिए।`;
      addActionIfValid(
        actions,
        { id: 'wallet.rewards', labelEn: 'Rewards Store', labelHi: 'इनाम स्टोर', route: '/wallet/rewards', kind: 'wallet' },
        validAnchors,
      );
      if (promosAllowed && canTopUp && need > 0) {
        addActionIfValid(
          actions,
          { id: 'wallet.topup', labelEn: 'Top Up Coins', labelHi: 'कॉइन जोड़ें', route: '/wallet/topup', funnel: 'topup', kind: 'wallet' },
          validAnchors,
        );
      }
    } else {
      summaryEn = `Wallet balance: ${coins} Coins (${earned} earned, ${purchased} purchased). Earned Coins redeem for eligible rewards; Purchased Coins unlock contests & series.`;
      summaryHi = `वॉलेट बैलेंस: ${coins} कॉइन (${earned} अर्जित, ${purchased} खरीदे)। अर्जित कॉइन इनाम के लिए और खरीदे कॉइन प्रतियोगिता/सीरीज़ के लिए उपयोग होते हैं।`;
      if (promosAllowed && ctx?.wallet.topUpEnabled && canMinorTopUp(ctx)) {
        addActionIfValid(
          actions,
          { id: 'wallet.topup', labelEn: 'Top Up Coins', labelHi: 'कॉइन जोड़ें', route: '/wallet/topup', funnel: 'topup', kind: 'wallet' },
          validAnchors,
        );
      }
      addActionIfValid(
        actions,
        { id: 'wallet.guide', labelEn: 'Coin Guide', labelHi: 'कॉइन गाइड', route: '/wallet/guide', kind: 'guide' },
        validAnchors,
      );
      if (ctx?.referral.enabled && promosAllowed) {
        addActionIfValid(
          actions,
          { id: 'wallet.referral', labelEn: 'Refer & Earn', labelHi: 'रेफ़र और कमाएँ', route: '/wallet/referral', funnel: 'referral', kind: 'wallet' },
          validAnchors,
        );
      }
    }
    if (ctx?.commerce?.pendingOrFailedOrder) {
      addActionIfValid(
        actions,
        {
          id: 'wallet.order',
          labelEn: 'Check Pending Order',
          labelHi: 'लंबित ऑर्डर देखें',
          route: `/orders/${ctx.commerce.pendingOrFailedOrder.id}`,
          kind: 'wallet',
        },
        validAnchors,
      );
    }
  } else if (pageKey === 'mistakes' || pageKey === 'analysis' || pageKey === 'result_detail' || pageKey === 'tests') {
    const mistakes = ctx?.learning.mistakesCount ?? 0;
    const acc = ctx?.learning.averageAccuracy ?? 0;
    if (pageKey === 'tests' && subTab) {
      subTabLabelEn = subTab === 'tournaments' ? 'Contests' : subTab === 'series' ? 'Series' : 'History';
      subTabLabelHi = subTab === 'tournaments' ? 'प्रतियोगिताएँ' : subTab === 'series' ? 'सीरीज़' : 'इतिहास';
    }
    summaryEn =
      mistakes > 0
        ? `${subTabLabelEn ? `${subTabLabelEn} · ` : ''}${mistakes} missed question(s) ready to review (avg accuracy ${acc}%).`
        : `${subTabLabelEn ? `${subTabLabelEn} · ` : ''}Average accuracy is ${acc}% across ${ctx?.learning.testsCompleted ?? 0} completed test(s).`;
    summaryHi =
      mistakes > 0
        ? `${subTabLabelHi ? `${subTabLabelHi} · ` : ''}समीक्षा के लिए ${mistakes} गलत प्रश्न तैयार हैं (औसत सटीकता ${acc}%)।`
        : `${subTabLabelHi ? `${subTabLabelHi} · ` : ''}${ctx?.learning.testsCompleted ?? 0} पूरे टेस्टों में औसत सटीकता ${acc}% है।`;

    if (mistakes > 0 && pageKey !== 'mistakes') {
      addActionIfValid(
        actions,
        { id: 'review.mistakes', labelEn: 'Fix Mistakes', labelHi: 'गलतियाँ सुधारें', route: '/mistakes', funnel: 'practice', kind: 'review' },
        validAnchors,
      );
    }
    if (pageKey !== 'analysis') {
      addActionIfValid(
        actions,
        { id: 'review.analysis', labelEn: 'Performance Analysis', labelHi: 'विश्लेषण देखें', route: '/analysis', funnel: 'practice', kind: 'review' },
        validAnchors,
      );
    }
    if (unownedSeries[0] && promosAllowed) {
      addActionIfValid(
        actions,
        {
          id: `review.series.${unownedSeries[0].slug}`,
          titleEn: unownedSeries[0].titleEn,
          titleHi: unownedSeries[0].titleHi || unownedSeries[0].titleEn,
          labelEn: 'Explore Mock Series',
          labelHi: 'मॉक सीरीज़ देखें',
          route: `/series/${unownedSeries[0].slug}`,
          funnel: 'series_purchase',
          kind: 'store',
        },
        validAnchors,
      );
    } else if (ctx?.duels.enabled) {
      addActionIfValid(
        actions,
        {
          id: 'review.duel',
          labelEn: 'Test Speed in 1v1',
          labelHi: '1v1 में गति परखें',
          route: '/arena?tab=quiz_battle',
          funnel: 'quiz_battle',
          kind: 'compete',
        },
        validAnchors,
      );
    }
  } else if (pageKey === 'exam_hub') {
    const hubKb = knowledgeForRoute(normPath, settings, undefined, ctx?.support.ticketsEnabled ?? true);
    summaryEn = hubKb?.summaryEn || '';
    summaryHi = hubKb?.summaryHi || '';
    addActionIfValid(
      actions,
      { id: 'examHub.store', labelEn: 'Browse Store', labelHi: 'स्टोर देखें', route: '/store', funnel: 'series_purchase', kind: 'continue' },
      validAnchors,
    );
    addActionIfValid(
      actions,
      { id: 'examHub.mistakes', labelEn: 'Mistakes Notebook', labelHi: 'गलतियों की नोटबुक', route: '/mistakes', funnel: 'practice', kind: 'review' },
      validAnchors,
    );
  } else {
    // Home & general screens: combine server intelligenceHints, revenueActions, unfinished work, mistakes, contests, duels & referrals.
    const unfinished = ctx?.learning.unfinishedAttempt;
    const enrolled = ctx?.learning.enrolledSeries;
    const goalRem = ctx ? Math.max(0, ctx.user.dailyGoalQuestions - ctx.user.answeredToday) : 0;

    if (unfinished) {
      summaryEn = `Continue your unfinished test "${unfinished.titleEn}" (${unfinished.answered}/${unfinished.total}).`;
      summaryHi = `अपना अधूरा टेस्ट "${unfinished.titleHi || unfinished.titleEn}" जारी रखें (${unfinished.answered}/${unfinished.total})।`;
      addActionIfValid(
        actions,
        { id: 'home.continue', labelEn: 'Continue Test', labelHi: 'टेस्ट जारी रखें', route: `/exam/${unfinished.attemptId}`, funnel: 'practice', kind: 'continue' },
        validAnchors,
      );
    } else if (ctx && ctx.learning.mistakesCount > 0) {
      summaryEn = `You have ${ctx.learning.mistakesCount} missed question(s) to review${goalRem > 0 ? ` and ${goalRem} question(s) left for today’s goal` : ''}.`;
      summaryHi = `समीक्षा के लिए ${ctx.learning.mistakesCount} गलत प्रश्न हैं${goalRem > 0 ? ` और आज के लक्ष्य के लिए ${goalRem} प्रश्न शेष हैं` : ''}।`;
      addActionIfValid(
        actions,
        { id: 'home.mistakes', labelEn: 'Fix Mistakes', labelHi: 'गलतियाँ सुधारें', route: '/mistakes', scrollAnchorId: 'home.mistakes', funnel: 'practice', kind: 'review' },
        validAnchors,
      );
    } else if (enrolled && enrolled.completedTests < enrolled.totalTests) {
      summaryEn = `Resume "${enrolled.titleEn}" (${enrolled.completedTests}/${enrolled.totalTests} tests completed).`;
      summaryHi = `"${enrolled.titleHi || enrolled.titleEn}" जारी रखें (${enrolled.completedTests}/${enrolled.totalTests} टेस्ट पूरे)।`;
      addActionIfValid(
        actions,
        { id: 'home.enrolled', labelEn: 'Open Series', labelHi: 'सीरीज़ खोलें', route: `/series/${enrolled.slug}`, scrollAnchorId: 'home.continue_card', funnel: 'practice', kind: 'continue' },
        validAnchors,
      );
    } else if (ctx && !ctx.user.goalCompletedToday) {
      summaryEn = `Answer ${Math.max(1, goalRem)} more question(s) to complete today’s goal.`;
      summaryHi = `आज का लक्ष्य पूरा करने के लिए ${Math.max(1, goalRem)} और प्रश्न हल करें।`;
    } else if (eligibleContests[0]) {
      const c = eligibleContests[0];
      summaryEn = `Eligible contest "${c.titleEn}" is open (${c.entryMode === 'FREE' ? 'Free entry' : `${c.entryCoins} Coins`}).`;
      summaryHi = `पात्र प्रतियोगिता "${c.titleHi || c.titleEn}" खुली है (${c.entryMode === 'FREE' ? 'मुफ़्त प्रवेश' : `${c.entryCoins} कॉइन`})।`;
      addActionIfValid(
        actions,
        { id: 'home.contest', labelEn: 'View Contest', labelHi: 'प्रतियोगिता देखें', route: `/tournament/${c.slug}`, scrollAnchorId: 'home.tournaments', funnel: 'contest', kind: 'compete' },
        validAnchors,
      );
    } else {
      const k = knowledgeForRoute(normPath, settings, undefined, ctx?.support.ticketsEnabled ?? true);
      summaryEn = k?.summaryEn ?? `${pageLabel(normPath, false)}: choose a study action below.`;
      summaryHi = k?.summaryHi ?? `${pageLabel(normPath, true)}: नीचे से उपयोगी विकल्प चुनें।`;
    }

    if ((ctx?.support.openTicketsCount ?? 0) > 0 && ctx?.support.latestTicket) {
      addActionIfValid(
        actions,
        {
          id: 'home.support',
          labelEn: 'Open Support Ticket',
          labelHi: 'सहायता टिकट देखें',
          route: `/support/${ctx.support.latestTicket.id}`,
          kind: 'support',
        },
        validAnchors,
      );
    }

    // Pull verified server intelligenceHints recommendations into the menu cards cleanly.
    for (const sRec of ctx?.intelligenceHints?.recommendations ?? []) {
      if (actions.length >= 3) break;
      if (!isServerRecEligible(sRec, ctx, optedOut)) continue;
      addActionIfValid(
        actions,
        {
          id: `hint:${sRec.id}`,
          titleEn: sRec.titleEn,
          titleHi: sRec.titleHi,
          detailEn: sRec.bodyEn,
          detailHi: sRec.bodyHi,
          labelEn: sRec.ctaEn,
          labelHi: sRec.ctaHi,
          route: sRec.subTab && !sRec.route.includes('tab=') ? `${sRec.route}?tab=${sRec.subTab}` : sRec.route,
          subTab: sRec.subTab ?? undefined,
          scrollAnchorId: sRec.anchorId ?? undefined,
          funnel: sRec.funnel,
          campaignId: sRec.campaignId ?? undefined,
          variantId: sRec.variantId ?? undefined,
          kind: mapFunnelKind(sRec.funnel),
        },
        validAnchors,
      );
    }

    // Merge top eligible local revenueOptimizer / engagement actions when slots remain.
    for (const rAct of options?.revenueActions ?? []) {
      if (actions.length >= 3) break;
      const funnel = mapRevenueTypeToFunnel(rAct);
      if (optedOut && ['topup', 'coin_duel', 'series_purchase', 'referral'].includes(funnel)) continue;
      addActionIfValid(
        actions,
        {
          id: `opt:${rAct.id}`,
          titleEn: rAct.actionLabelEn,
          titleHi: rAct.actionLabelHi,
          detailEn: rAct.messageEn,
          detailHi: rAct.messageHi,
          labelEn: rAct.actionLabelEn,
          labelHi: rAct.actionLabelHi,
          route: rAct.actionRoute,
          scrollAnchorId: rAct.scrollAnchorId,
          funnel,
          campaignId: rAct.campaignId,
          variantId: rAct.variantId,
          kind: mapFunnelKind(funnel),
        },
        validAnchors,
      );
    }

    if (actions.length < 3 && (!personalized || profile?.persona !== 'competitor') && pageKey !== 'practice') {
      addActionIfValid(
        actions,
        {
          id: 'home.practice',
          labelEn: 'Browse Practice',
          labelHi: 'अभ्यास देखें',
          route: '/store',
          scrollAnchorId: 'home.practice',
          funnel: 'series_purchase',
          kind: 'learn',
        },
        validAnchors,
      );
    }
    if (actions.length < 3 && ctx?.duels.enabled) {
      addActionIfValid(
        actions,
        {
          id: 'home.duel',
          labelEn: 'Play 1v1 Battle',
          labelHi: '1v1 मुकाबला',
          route: '/arena?tab=quiz_battle',
          subTab: 'duels',
          scrollAnchorId: 'home.battle',
          funnel: 'quiz_battle',
          kind: 'compete',
        },
        validAnchors,
      );
    }
  }

  // Merge decisionEngine winning action, server intelligenceHints & revenueActions on contextual pages if slots < 3.
  if (pageKey !== 'home' && actions.length < 3) {
    const decEv = options?.decision?.selected;
    if (decEv && decEv.actionRoute && (decEv.actionLabelEn || decEv.actionLabelHi)) {
      const decFunnel: PetFunnelGoal =
        decEv.actionRoute.includes('tab=coin') || decEv.actionRoute.includes('tab=stake_duel')
          ? 'coin_duel'
          : decEv.actionRoute.includes('tab=duels') || decEv.actionRoute.includes('tab=quiz_battle')
            ? 'quiz_battle'
            : decEv.actionRoute.startsWith('/wallet/topup')
              ? 'topup'
              : decEv.actionRoute.startsWith('/wallet/referral')
                ? 'referral'
                : decEv.actionRoute.startsWith('/tournament/')
                  ? 'contest'
                  : 'series_purchase';
      const isCommercial = ['topup', 'coin_duel', 'series_purchase', 'referral'].includes(decFunnel);
      if (!optedOut || !isCommercial) {
        addActionIfValid(
          actions,
          {
            id: `dec:${decEv.id}`,
            titleEn: decEv.actionLabelEn || decEv.messageEn,
            titleHi: decEv.actionLabelHi || decEv.messageHi,
            detailEn: decEv.messageEn,
            detailHi: decEv.messageHi,
            labelEn: decEv.actionLabelEn || 'Explore',
            labelHi: decEv.actionLabelHi || 'देखें',
            route: decEv.actionRoute,
            scrollAnchorId: decEv.scrollAnchorId,
            funnel: decFunnel,
            campaignId: decEv.campaignId,
            kind: mapFunnelKind(decFunnel),
          },
          validAnchors,
        );
      }
    }

    for (const sRec of ctx?.intelligenceHints?.recommendations ?? []) {
      if (actions.length >= 3) break;
      if (!isServerRecEligible(sRec, ctx, optedOut)) continue;
      addActionIfValid(
        actions,
        {
          id: `hint:${sRec.id}`,
          titleEn: sRec.titleEn,
          titleHi: sRec.titleHi,
          detailEn: sRec.bodyEn,
          detailHi: sRec.bodyHi,
          labelEn: sRec.ctaEn,
          labelHi: sRec.ctaHi,
          route: sRec.subTab && !sRec.route.includes('tab=') ? `${sRec.route}?tab=${sRec.subTab}` : sRec.route,
          subTab: sRec.subTab ?? undefined,
          scrollAnchorId: sRec.anchorId ?? undefined,
          funnel: sRec.funnel,
          campaignId: sRec.campaignId ?? undefined,
          variantId: sRec.variantId ?? undefined,
          kind: mapFunnelKind(sRec.funnel),
        },
        validAnchors,
      );
    }

    const sortedRev = [...(options?.revenueActions ?? [])];
    if (personalized && options?.psychologyProfile) {
      const rp = options.psychologyProfile.revenuePropensity;
      sortedRev.sort((a, b) => {
        const scoreProp = (act: RevenueAction) => {
          const f = mapRevenueTypeToFunnel(act);
          const p =
            f === 'topup'
              ? rp.topupProbability
              : f === 'contest'
                ? rp.contestEntryProbability
                : f === 'coin_duel' || f === 'quiz_battle'
                  ? rp.duelProbability
                  : f === 'series_purchase'
                    ? rp.seriesPurchaseProbability
                    : f === 'referral'
                      ? rp.referralProbability
                      : 0.2;
          return act.expectedRevenue + p * 12;
        };
        return scoreProp(b) - scoreProp(a);
      });
    }

    for (const rAct of sortedRev) {
      if (actions.length >= 3) break;
      const funnel = mapRevenueTypeToFunnel(rAct);
      if (optedOut && ['topup', 'coin_duel', 'series_purchase', 'referral'].includes(funnel)) continue;
      addActionIfValid(
        actions,
        {
          id: `opt:${rAct.id}`,
          titleEn: rAct.actionLabelEn,
          titleHi: rAct.actionLabelHi,
          detailEn: rAct.messageEn,
          detailHi: rAct.messageHi,
          labelEn: rAct.actionLabelEn,
          labelHi: rAct.actionLabelHi,
          route: rAct.actionRoute,
          scrollAnchorId: rAct.scrollAnchorId,
          funnel,
          campaignId: rAct.campaignId,
          variantId: rAct.variantId,
          kind: mapFunnelKind(funnel),
        },
        validAnchors,
      );
    }
  }

  if (actions.length === 0) {
    const k = knowledgeForRoute(normPath, settings, undefined, ctx?.support.ticketsEnabled ?? true);
    if (k && k.actionRoute && !petRouteMatches(k.actionRoute, normPath)) {
      addActionIfValid(
        actions,
        {
          id: `know.${k.id}`,
          labelEn: k.actionLabelEn || 'Explore',
          labelHi: k.actionLabelHi || 'देखें',
          route: k.actionRoute,
          kind: 'guide',
        },
        validAnchors,
      );
    } else if (pageEntry?.anchors[0]) {
      addActionIfValid(
        actions,
        {
          id: 'ctx.guide',
          labelEn: pageEntry.anchors[0].labelEn,
          labelHi: pageEntry.anchors[0].labelHi,
          scrollAnchorId: pageEntry.anchors[0].id,
          kind: 'guide',
        },
        validAnchors,
      );
    }
  }

  const quickReplies = buildQuickRepliesForFunnelContext(pageKey, subTab, ctx, promosAllowed);

  return {
    summaryEn: summaryEn || `${pageLabel(normPath, false)}: ready to assist.`,
    summaryHi: summaryHi || `${pageLabel(normPath, true)}: सहायता के लिए तैयार।`,
    ...(subTabLabelEn ? { subTabLabelEn } : {}),
    ...(subTabLabelHi ? { subTabLabelHi } : {}),
    actions: actions.slice(0, 3),
    quickReplies,
  };
}
