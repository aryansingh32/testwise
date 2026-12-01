import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const ts = require('../../node_modules/typescript');

function loadTs(filePath) {
  const cache = {};
  function run(p) {
    if (cache[p]) return cache[p].exports;
    const mod = { exports: {} };
    cache[p] = mod;
    const src = readFileSync(p, 'utf8');
    const code = ts.transpile(src, { module: ts.ModuleKind.CommonJS, resolveJsonModule: true, esModuleInterop: true });
    const localRequire = (spec) => {
      if (spec.startsWith('.')) {
        const resolved = join(dirname(p), spec);
        if (spec.endsWith('.json')) {
          const data = JSON.parse(readFileSync(resolved, 'utf8'));
          return { __esModule: true, default: data, ...data };
        }
        return run(`${resolved}.ts`);
      }
      if (spec === '@testwise/shared') return require('../../packages/shared/dist/index.js');
      return require(spec);
    };
    new Function('exports', 'require', 'module', code)(mod.exports, localRequire, mod);
    return mod.exports;
  }
  return run(filePath);
}

const { createPetRng } = loadTs('apps/mobile/src/pet/rng.ts');
const { PetEventQueue } = loadTs('apps/mobile/src/pet/events.ts');
const intel = loadTs('apps/mobile/src/pet/intelligence.ts');
const tracker = loadTs('apps/mobile/src/pet/tracker.ts');
const { PET_DEFAULT_CONFIG } = require('../../packages/shared/dist/index.js');

// 1. Seeded RNG determinism
const a = createPetRng(4242);
const b = createPetRng(4242);
assert.deepEqual(
  Array.from({ length: 8 }, () => a.next()),
  Array.from({ length: 8 }, () => b.next()),
);

// 2. Micro-event priority queue deduplication & cooldown
const q = new PetEventQueue(99);
const ruleNotif = intel.ruleById(PET_DEFAULT_CONFIG, 'notification_arrived');
const now = 1_000_000;
assert.equal(
  q.enqueue(
    {
      id: 'n1',
      ruleId: 'notification_arrived',
      priority: 24,
      dedupeKey: 'notif:1',
      createdAt: now,
      expiresAt: now + 60_000,
      animation: 'Idle_and_Blinking',
      messageEn: 'Alert 1',
      messageHi: 'सूचना 1',
    },
    ruleNotif,
    now,
  ),
  true,
);
assert.equal(
  q.enqueue(
    {
      id: 'n1-dup',
      ruleId: 'notification_arrived',
      priority: 24,
      dedupeKey: 'notif:1',
      createdAt: now + 100,
      expiresAt: now + 60_000,
      animation: 'Idle_and_Blinking',
      messageEn: 'Alert 1 dup',
      messageHi: 'सूचना 1',
    },
    ruleNotif,
    now + 100,
  ),
  false,
);
const taken = q.takeNext(now + 200);
assert.equal(taken.id, 'n1');
assert.equal(
  q.canSchedule(ruleNotif, 'notif:2', now + 5000),
  false,
  'Cooldown should prevent spamming back-to-back notifications',
);

// 3. Strictly grounded next practice advice (zero fabrication on empty learner)
const emptyCtx = {
  generatedAt: new Date(now).toISOString(),
  user: {
    id: 'u1',
    firstName: 'Riya',
    displayName: 'Riya',
    language: 'HI',
    audience: 'EXAM',
    classLevel: null,
    examNames: [{ en: 'SSC CGL', hi: 'एसएससी सीजीएल' }],
    xp: 10,
    level: 1,
    xpForNextLevel: 100,
    xpIntoLevel: 10,
    streakDays: 1,
    dailyGoalQuestions: 25,
    answeredToday: 0,
    goalCompletedToday: false,
  },
  learning: {
    testsCompleted: 0,
    averageAccuracy: 0,
    lastScorePercent: null,
    bestScorePercent: null,
    isLatestPersonalBest: false,
    daysSinceLastActivity: null,
    unfinishedAttempt: null,
    enrolledSeries: null,
    weakSubject: null,
    mistakesCount: 0,
  },
  competitions: { liveCount: 0, upcomingCount: 0, upcomingRegistered: [], featuredContests: [] },
  duels: { enabled: true, paidEnabled: true, rating: 1200, tierName: 'Bronze', tierNameHi: 'कांस्य', wins: 0, streak: 0, cheapestPaidOffer: null },
  promotions: { ads: [] },
  notifications: { unreadCount: 0, recentUnread: [] },
  support: { ticketsEnabled: true, contactEmail: 'help@testwise.local', hoursEn: '9-6', hoursHi: '9-6', openTicketsCount: 0, latestTicket: null, faqs: [] },
  wallet: {
    enabled: true,
    coinBalanceSummaryVisible: true,
    availableCoins: 10,
    earnedCoins: 10,
    purchasedCoins: 0,
    topUpEnabled: true,
    redemptionsEnabled: true,
    upiPayoutsEnabled: false,
    coinValuePaise: 10,
    cheapestPack: { id: 'p1', titleEn: 'Starter', titleHi: null, coins: 500, bonusCoins: 0, pricePaise: 5000 },
  },
  referral: {
    enabled: true,
    code: 'TWRIYA12',
    totalFriends: 0,
    totalCoinsEarned: 0,
    signupBonusCoins: 50,
    referrerSignupBonusCoins: 25,
    tierAPercent: 3,
    tierBPercent: 2,
    tierCPercent: 1,
  },
};

const adviceHi = intel.buildNextPracticeAdvice(emptyCtx, null, true);
assert(adviceHi.text.includes('एसएससी सीजीएल') && adviceHi.actionRoute === '/store');
assert(!adviceHi.text.includes('%'), 'Must not fabricate accuracy when testsCompleted === 0');

// 4. Context event derivation (imminent contest + unread notification + ads + topup + coin stage)
const activeCtx = {
  ...emptyCtx,
  competitions: {
    liveCount: 1,
    upcomingCount: 1,
    upcomingRegistered: [{ slug: 'mega-ssc', titleEn: 'Mega SSC', titleHi: 'मेगा एसएससी', startsAt: new Date(now + 1800_000).toISOString(), minutesUntilStart: 30 }],
    featuredContests: [
      {
        slug: 'olympiad-gold',
        titleEn: 'National Maths Olympiad',
        titleHi: 'राष्ट्रीय गणित ओलंपियाड',
        status: 'REG_OPEN',
        format: 'MASS',
        entryMode: 'PAID',
        entryCoins: 50,
        prizePoolCoins: 5000,
        topRewardEn: 'Medal + 2000 Coins',
        topRewardHi: null,
        startsAt: new Date(now + 7200_000).toISOString(),
        minutesUntilStart: 120,
        questionCount: 30,
        durationMinutes: 45,
        seatsLeft: 8,
        rulesSummaryEn: '+4 for correct, -1 negative marking.',
        rulesSummaryHi: 'सही पर +4, गलत पर -1।',
        registered: false,
      },
    ],
  },
  promotions: {
    ads: [
      {
        id: 'ad1',
        placement: 'EVENT_AD',
        tagEn: 'MEGA EVENT',
        tagHi: null,
        titleEn: 'Win Olympiad Scholarships',
        titleHi: 'ओलंपियाड छात्रवृत्ति जीतें',
        subtitleEn: 'Limited seats open now',
        subtitleHi: null,
        ctaEn: 'Join Now',
        ctaHi: 'अभी जुड़ें',
        linkType: 'TOURNAMENT',
        linkTarget: 'olympiad-gold',
      },
    ],
  },
  notifications: {
    unreadCount: 1,
    recentUnread: [{ id: 'n99', category: 'TOURNAMENTS', titleEn: 'Duel invite', titleHi: 'मुकाबला निमंत्रण', link: '/duels', createdAt: new Date(now).toISOString() }],
  },
};

let prof = tracker.createInitialBehaviorProfile(now);
prof = tracker.recordRouteVisit(prof, '/wallet/topup', activeCtx, now);
assert.equal(prof.persona, 'ready_to_topup');

const derived = intel.deriveContextEvents(activeCtx, PET_DEFAULT_CONFIG, new Set(), emptyCtx, now, prof, '/arena');
assert(derived.some((d) => d.ruleId === 'notification_arrived' && d.animation === 'Idle_and_Blinking' && !d.peekZone));
assert(derived.some((d) => d.ruleId === 'competition_approaching' && d.actionRoute === '/tournament/mega-ssc'));
assert(!derived.some((d) => d.ruleId === 'topup_hint'), 'Featured prices and persona must never manufacture purchase intent');
assert(!intel.buildCoinsAndReferralAdvice(activeCtx, null, false).text.includes('lifetime'));
assert(!derived.some((d) => /both get rewarded|lifetime/.test(d.messageEn)));
assert(derived.some((d) => d.ruleId === 'ad_promoted' && d.actionRoute === '/tournament/olympiad-gold'));
assert(derived.some((d) => d.ruleId === 'coin_stage_intro'));

const contestAdvice = intel.buildContestAdvice(activeCtx, false);
assert(contestAdvice.text.includes('National Maths Olympiad') && contestAdvice.text.includes('MASS') && contestAdvice.text.includes('+4'));

const coinsAdvice = intel.buildCoinsAndReferralAdvice(activeCtx, null, false);
assert(coinsAdvice.text.includes('TWRIYA12') && coinsAdvice.actionRoute === '/wallet/topup' && coinsAdvice.secondaryActionRoute === '/wallet/referral');

console.log('PASS: seeded RNG, event queue, behavioral persona tracker, revenue/ad/contest derivation & bilingual grounded advice');

const { promotionDecision } = loadTs('apps/mobile/src/pet/promotionPolicy.ts');
const commercial = derived.find((d) => d.ruleId === 'ad_promoted');
assert(commercial);
const policy = { enabled: true, optedOut: false, route: '/home', context: { ...activeCtx, learning: { ...activeCtx.learning, testsCompleted: 2 } }, authorized: true };
assert.equal(promotionDecision(commercial, { ...policy, optedOut: true }).reason, 'user_opt_out');
assert.equal(promotionDecision(commercial, { ...policy, authorized: false }).reason, 'server_eligibility_unverified');
assert.equal(promotionDecision(commercial, { ...policy, route: '/support/new' }).reason, 'protected_task');
assert.equal(promotionDecision(commercial, { ...policy, context: emptyCtx }).reason, 'beginner_journey');
assert.equal(q.enqueue({ ...commercial, expiresAt: now - 1 }, undefined, now), false);
console.log('PASS: promotion restrictions and expired-event rejection');

// 5. Audience segmentation, explicit coin shortfall intent, payment recovery, minor compliance, and SILENCE decision engine
const segmentsMod = loadTs('apps/mobile/src/pet/segments.ts');
const decisionMod = loadTs('apps/mobile/src/pet/decisionEngine.ts');

const paidCtx = {
  ...activeCtx,
  user: { ...activeCtx.user, accountAgeDays: 1, isMinor: false, minorTopUpAllowed: true },
  learning: { ...activeCtx.learning, testsCompleted: 3, daysSinceLastActivity: 0 },
  wallet: { ...activeCtx.wallet, availableCoins: 40, earnedCoins: 40, purchasedCoins: 0 },
  commerce: {
    paidOrdersCount: 1,
    topupOrdersCount: 0,
    lastOrder: { id: 'o1', kind: 'SERIES', status: 'PAID', amountPaise: 9900, descriptionEn: 'SSC Tier-1 Pack', createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() },
    pendingOrFailedOrder: { id: 'o2', kind: 'COIN_TOPUP', status: 'FAILED', amountPaise: 5000, descriptionEn: 'Starter Pack', createdAt: new Date(now).toISOString() },
    ownedSeriesIds: ['owned-1'],
    recommendedSeries: [{ id: 's2', slug: 'ssc-mains', titleEn: 'SSC CGL Mains', titleHi: null, pricePaise: 9900, mrpPaise: 19900, priceCoins: 990, mrpCoins: 1990, freeTestCount: 2, totalTests: 15, examNameEn: 'SSC CGL', examNameHi: null }],
    packs: [
      { id: 'p1', titleEn: 'Starter Pack', titleHi: null, coins: 500, bonusCoins: 0, pricePaise: 5000, badgeEn: null, badgeHi: null, coinsPerRupee: 10 },
      { id: 'p2', titleEn: 'Pro Pack', titleHi: null, coins: 1200, bonusCoins: 200, pricePaise: 10000, badgeEn: 'Best Value', badgeHi: null, coinsPerRupee: 14 },
    ],
  },
  dailyRewards: { enabled: true, streakCount: 2, dailyClaimable: true, nextDailyCoins: 15, claimableMissionsCount: 1 },
  rewardedAds: { available: false, provider: null, dailyRemaining: 0, dailyCap: 0, cooldownRemainingSeconds: 0, rewardCoins: 0 },
  promotionAuth: {
    authorized: true,
    reason: 'authorized',
    sessionCap: 1,
    dailyCap: 2,
    usedToday: 0,
    minIntervalSeconds: 90,
    cohort: 'treatment',
    experiment: 'companion-v1',
    campaigns: [
      {
        id: 'camp-topup-1',
        name: 'Starter Topup Nudge',
        type: 'topup_conversion',
        priority: 22,
        titleEn: 'Starter Pack',
        titleHi: 'स्टार्टर पैक',
        bodyEn: 'Hi {{name}}, explore our Starter Coin Pack when you need contest entries.',
        bodyHi: '{{name}}, प्रतियोगिता के लिए कॉइन पैक देखें।',
        ctaLabelEn: 'See Packs',
        ctaLabelHi: 'पैक देखें',
        actionId: 'SHOW_TOPUP_OPTIONS',
        actionRoute: '/wallet/topup',
        linkedPackId: 'p1',
        linkedSeriesSlug: '',
        linkedTournamentSlug: '',
        couponCode: '',
        cooldownSeconds: 3600,
        maxImpressionsPerDay: 1,
        maxImpressionsPerSession: 1,
        hideAfterDismissals: 2,
      },
    ],
  },
};

const segRes = segmentsMod.evaluateSegments(paidCtx, prof, { promotionsDisabled: false });
assert(segRes.segments.includes('newly_registered'));
assert(segRes.segments.includes('first_time_customer'));
assert(segRes.segments.includes('premium_interested'));
assert(!segRes.segments.includes('eligible_rewarded_ad'), 'Must not mark rewarded ad eligible when provider unavailable');

const adAdvice = intel.buildRewardedAdAdvice(paidCtx, false);
assert(adAdvice.text.includes('not currently active'), 'Honest fallback when no rewarded ad SDK exists');

const shortfallEv = intel.buildShortfallEvent(
  { type: 'coin_shortfall', kind: 'tournament', slugOrId: 'olympiad-gold', titleEn: 'Olympiad Gold', verifiedPriceCoins: 500, availableCoins: 40, returnTo: '/tournament/olympiad-gold', timestamp: now },
  paidCtx,
  PET_DEFAULT_CONFIG,
  now,
);
assert(shortfallEv.messageEn.includes('460 short') && shortfallEv.messageEn.includes('500 Coins') && shortfallEv.explicitUserIntent);

// Verify Decision Engine chooses SILENCE when session unsolicited budget exhausted
const silencedBudget = decisionMod.evaluatePetDecision({
  candidates: [commercial],
  context: paidCtx,
  settings: { ...PET_DEFAULT_CONFIG, promotionsEnabled: true },
  prefs: { hidden: false, paused: false, reducedMotion: false, muted: true, promotionsDisabled: false },
  profile: prof,
  route: '/home',
  now,
  unsolicitedShownSession: PET_DEFAULT_CONFIG.maxUnsolicitedPerSession,
});
assert.equal(silencedBudget.decision, 'SILENCE');

// Explicit coin shortfall MUST still assist on non-protected page while blocking minor top-up CTA when restricted
const actShortfall = decisionMod.evaluatePetDecision({
  candidates: [shortfallEv],
  context: paidCtx,
  settings: { ...PET_DEFAULT_CONFIG, promotionsEnabled: false },
  prefs: { hidden: false, paused: false, reducedMotion: false, muted: true, promotionsDisabled: true },
  profile: prof,
  route: '/tournament/olympiad-gold',
  now,
  unsolicitedShownSession: 2,
});
assert.equal(actShortfall.decision, 'ACT');

const minorCtx = { ...paidCtx, user: { ...paidCtx.user, isMinor: true, minorTopUpAllowed: false } };
const minorShortfall = decisionMod.evaluatePetDecision({
  candidates: [shortfallEv],
  context: minorCtx,
  settings: { ...PET_DEFAULT_CONFIG, promotionsEnabled: true },
  prefs: { hidden: false, paused: false, reducedMotion: false, muted: true, promotionsDisabled: false },
  profile: prof,
  route: '/tournament/olympiad-gold',
  now,
});
assert.equal(minorShortfall.decision, 'SILENCE');

// Authorized campaign fires within caps, and suppresses on session cap or control cohort
const campEvents = intel.deriveContextEvents(paidCtx, PET_DEFAULT_CONFIG, new Set(), null, now, prof, '/home');
const campEv = campEvents.find((e) => e.ruleId === 'campaign_impression');
assert(campEv);
const actCamp = decisionMod.evaluatePetDecision({
  candidates: [campEv],
  context: paidCtx,
  settings: { ...PET_DEFAULT_CONFIG, promotionsEnabled: true },
  prefs: { hidden: false, paused: false, reducedMotion: false, muted: true, promotionsDisabled: false },
  profile: prof,
  route: '/home',
  now,
});
assert.equal(actCamp.decision, 'ACT');

const cappedCamp = decisionMod.evaluatePetDecision({
  candidates: [campEv],
  context: paidCtx,
  settings: { ...PET_DEFAULT_CONFIG, promotionsEnabled: true },
  prefs: { hidden: false, paused: false, reducedMotion: false, muted: true, promotionsDisabled: false },
  profile: prof,
  route: '/home',
  now,
  sessionPromosShown: 1,
});
assert.equal(cappedCamp.decision, 'SILENCE');

console.log('PASS: segmentation, shortfall intent, minor gate, honest ads, campaign caps, and silence-first decision engine');
