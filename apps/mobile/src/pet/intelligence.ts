import {
  formatRupees,
  petRouteMatches,
  type PetConfig,
  type PetContextDto,
  type PetFeatureGate,
  type PetKnowledgeEntry,
  type PetMicroEventId,
  type PublicAppConfig,
} from '@testwise/shared';
import type { PetMicroEvent } from './events';
import type {
  PetCoinShortfallIntent,
  PetPaymentFailureIntent,
  PetPaymentSuccessIntent,
} from './intent';
import { isCategoryCoolingDown, type PetBehaviorProfile } from './tracker';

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
  if (path === '/home') return hi ? 'होम' : 'Home';
  if (path.startsWith('/store') || path.startsWith('/series')) return hi ? 'अभ्यास और टेस्ट सीरीज़' : 'Practice & Test Series';
  if (path.startsWith('/arena') || path.startsWith('/tournament') || path.startsWith('/duels')) {
    return hi ? 'प्रतियोगिता अखाड़ा' : 'Compete & Contests';
  }
  if (path.startsWith('/tests') || path.startsWith('/result')) return hi ? 'मेरे टेस्ट और परिणाम' : 'My Tests & Results';
  if (path.startsWith('/mistakes')) return hi ? 'गलतियों की समीक्षा' : 'Fix Mistakes';
  if (path.startsWith('/analysis')) return hi ? 'प्रदर्शन विश्लेषण' : 'Performance Analysis';
  if (path.startsWith('/wallet') || path.startsWith('/orders')) return hi ? 'वॉलेट और कॉइन' : 'Wallet & Coins';
  if (path.startsWith('/notifications') || path.startsWith('/notification-settings')) {
    return hi ? 'सूचनाएँ' : 'Notifications';
  }
  if (path.startsWith('/support')) return hi ? 'सहायता केंद्र' : 'Support';
  if (path.startsWith('/profile') || path.startsWith('/settings') || path.startsWith('/privacy')) {
    return hi ? 'प्रोफ़ाइल और सेटिंग्स' : 'Profile & Settings';
  }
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
  // Prefer entries whose primary route matches directly.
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

function adActionRoute(ad: PetContextDto['promotions']['ads'][number]): string | undefined {
  if (ad.linkTarget && !/^[a-zA-Z0-9_-]+$/.test(ad.linkTarget)) return undefined;
  if (ad.linkType === 'TOURNAMENT' && ad.linkTarget) return `/tournament/${ad.linkTarget}`;
  if (ad.linkType === 'SERIES' && ad.linkTarget) return `/series/${ad.linkTarget}`;
  if (ad.linkType === 'EXAM') return '/arena';
  return undefined;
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
        ? `${subj} में आपकी सटीकता ${ctx.learning.weakSubject.accuracy}% है और समीक्षा के लिए ${ctx.learning.mistakesCount} गलत प्रश्न हैं। इन्हें सुधारकर 1v1 मुकाबले में जीतें!`
        : `Your accuracy in ${subj} is ${ctx.learning.weakSubject.accuracy}%, with ${ctx.learning.mistakesCount} missed question(s) ready to review. Fixing these gives you an edge in 1v1 Battles!`,
      actionLabel: hi ? 'गलतियाँ सुधारें' : 'Review mistakes',
      actionRoute: '/mistakes',
      ...(ctx.duels.enabled ? { secondaryActionLabel: hi ? '1v1 मुकाबला' : '1v1 Battle', secondaryActionRoute: '/arena?tab=duels' } : {}),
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
        ? `${exam ? `${exam} के लिए ` : ''}अभी तक कोई टेस्ट सबमिट नहीं हुआ है। मुफ़्त झलक टेस्ट से शुरुआत करें, फिर प्रतियोगिता में कॉइन जीतें!`
        : `No tests submitted yet${exam ? ` for ${exam}` : ''}. Start with a free preview mock in Practice tests, then compete for Coins!`,
      ...(storeOn ? { actionLabel: hi ? 'अभ्यास शुरू करें' : 'Start practising', actionRoute: '/store' } : { actionLabel: hi ? 'मेरे टेस्ट देखें' : 'View My Tests', actionRoute: '/tests' }),
      ...(ctx.duels.enabled ? { secondaryActionLabel: hi ? '1v1 आज़माएँ' : 'Try 1v1', secondaryActionRoute: '/arena?tab=duels' } : {}),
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
        : `Answer ${rem} more question(s) to finish today’s goal (current average accuracy: ${ctx.learning.averageAccuracy}%).${extraEn}`,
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
      ? `आज का लक्ष्य पूरा हो चुका है (${ctx.learning.averageAccuracy}% सटीकता)! अब 1v1 मुकाबला या लाइव प्रतियोगिता खेलकर कॉइन कमाने का सही समय है!`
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

export function buildProgressAdvice(ctx: PetContextDto | null, hi: boolean, profile?: PetBehaviorProfile): PetAdvice {
  if (!ctx) {
    return {
      text: hi ? 'अभी प्रगति डेटा उपलब्ध नहीं है। थोड़ी देर बाद फिर देखें।' : 'Progress details are unavailable right now. Please try again shortly.',
    };
  }
  const remXp = Math.max(0, ctx.user.xpForNextLevel - ctx.user.xpIntoLevel);
  const personaHint =
    profile?.persona === 'competitor'
      ? hi
        ? 'शैली: प्रतिस्पर्धी खिलाड़ी'
        : 'Style: Competitive challenger'
      : profile?.persona === 'scholar'
        ? hi
          ? 'शैली: नियमित अभ्यासकर्ता'
          : 'Style: Focused learner'
        : profile?.persona === 'earner'
          ? hi
            ? 'शैली: पुरस्कार व कॉइन केंद्रित'
            : 'Style: Reward builder'
          : profile?.persona === 'ready_to_topup'
            ? hi
              ? 'शैली: बड़ी प्रतियोगिताओं के लिए तैयार'
              : 'Style: Ready for pro contests'
            : hi
              ? 'शैली: नई शुरुआत'
              : 'Style: Rising newcomer';

  const parts = hi
    ? [
        `${ctx.user.firstName} · स्तर ${ctx.user.level} (${ctx.user.xp} XP, अगले स्तर के लिए ${remXp} XP)`,
        `आज: ${ctx.user.answeredToday}/${ctx.user.dailyGoalQuestions} प्रश्न · स्ट्रीक: ${ctx.user.streakDays} दिन`,
        ctx.wallet.enabled ? `कॉइन: ${ctx.wallet.availableCoins} (अर्जित ${ctx.wallet.earnedCoins}) · ड्यूल रेटिंग: ${ctx.duels.rating} (${ctx.duels.tierNameHi})` : `ड्यूल रेटिंग: ${ctx.duels.rating}`,
        ctx.learning.testsCompleted > 0
          ? `पूरे टेस्ट: ${ctx.learning.testsCompleted} · औसत सटीकता: ${ctx.learning.averageAccuracy}% · ${personaHint}`
          : `अभी तक कोई टेस्ट पूरा नहीं हुआ · ${personaHint}`,
      ]
    : [
        `${ctx.user.firstName} · Level ${ctx.user.level} (${ctx.user.xp} XP, ${remXp} XP to next level)`,
        `Today: ${ctx.user.answeredToday}/${ctx.user.dailyGoalQuestions} questions · Streak: ${ctx.user.streakDays} day(s)`,
        ctx.wallet.enabled ? `Coins: ${ctx.wallet.availableCoins} (${ctx.wallet.earnedCoins} earned) · 1v1 Rating: ${ctx.duels.rating} (${ctx.duels.tierName})` : `1v1 Rating: ${ctx.duels.rating}`,
        ctx.learning.testsCompleted > 0
          ? `Tests done: ${ctx.learning.testsCompleted} · Avg accuracy: ${ctx.learning.averageAccuracy}% · ${personaHint}`
          : `No submitted tests yet · ${personaHint}`,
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

  const featured = ctx.competitions.featuredContests?.[0];
  if (featured) {
    const title = hi ? featured.titleHi || featured.titleEn : featured.titleEn;
    const entry = featured.entryMode === 'FREE' ? (hi ? 'मुफ़्त प्रवेश' : 'Free entry') : hi ? `${featured.entryCoins} कॉइन शुल्क` : `${featured.entryCoins} Coins entry`;
    const prize = featured.prizePoolCoins > 0 ? (hi ? `इनाम पूल: ${featured.prizePoolCoins} कॉइन` : `Prize pool: ${featured.prizePoolCoins} Coins`) : '';
    const rules = (hi ? featured.rulesSummaryHi || featured.rulesSummaryEn : featured.rulesSummaryEn) ?? '';
    lines.push(
      hi
        ? `प्रमुख प्रतियोगिता: "${title}" [${featured.format}] · ${entry} · ${featured.questionCount} प्रश्न/${featured.durationMinutes} मिनट${prize ? ` · ${prize}` : ''}${featured.seatsLeft <= 10 ? ` · केवल ${featured.seatsLeft} सीटें बचीं!` : ''}`
        : `Featured: "${title}" [${featured.format}] · ${entry} · ${featured.questionCount} Qs / ${featured.durationMinutes}m${prize ? ` · ${prize}` : ''}${featured.seatsLeft <= 10 ? ` · Only ${featured.seatsLeft} seats left!` : ''}`,
    );
    if (rules) lines.push(hi ? `नियम: ${rules}` : `Rules: ${rules}`);
  }

  const ad = ctx.promotions?.ads?.[0];
  if (ad) {
    const adTitle = hi ? ad.titleHi || ad.titleEn : ad.titleEn;
    lines.push(hi ? `विशेष अलर्ट: ${adTitle}` : `Spotlight offer: ${adTitle}`);
  }

  if (lines.length === 0) {
    return {
      text: hi
        ? 'अभी कोई निकटवर्ती प्रतियोगिता नहीं दिख रही। आप तुरंत 1v1 मुकाबला खेलकर XP और ईएलओ रेटिंग बढ़ा सकते हैं!'
        : 'No contests starting right now — jump into a quick 1v1 Battle anytime to build rating and win rewards!',
      actionLabel: hi ? '1v1 खेलें' : 'Play 1v1 Battle',
      actionRoute: '/arena?tab=duels',
      secondaryActionLabel: hi ? 'प्रतियोगिता देखें' : 'Browse Compete',
      secondaryActionRoute: '/arena',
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
    secondaryActionLabel: hi ? '1v1 मुकाबला खेलें' : '1v1 & Coin Battles',
    secondaryActionRoute: ctx.duels.paidEnabled ? '/arena?tab=coin' : '/arena?tab=duels',
  };
}

export function buildReferralSharePayload(ctx: PetContextDto | null, hi: boolean): { code: string | null; shareText: string | null } {
  if (!ctx?.referral.enabled || !ctx.referral.code) return { code: null, shareText: null };
  const url = ctx.referral.shareUrl || '';
  const bonus = ctx.referral.signupBonusCoins;
  const shareText = hi
    ? `Testwise पर मेरे साथ मॉक टेस्ट अभ्यास करें!${bonus > 0 ? ` लागू शर्तों के तहत साइन-अप बोनस (${bonus} कॉइन) के लिए` : ''} मेरा कोड ${ctx.referral.code} उपयोग करें${url ? `: ${url}` : ''}`
    : `Practice mock tests & live contests with me on Testwise! Use my invite code ${ctx.referral.code}${bonus > 0 ? ` (active signup bonus terms: ${bonus} Coins)` : ''}${url ? `\n${url}` : ''}`;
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
      ? 'रिवार्डेड वीडियो विज्ञापन अभी सक्रिय नहीं हैं। आप दैनिक चेक-इन, अभ्यास लक्ष्यों और पात्र रेफ़रल से मुफ़्त कॉइन कमा सकते हैं।'
      : 'Rewarded video ads are not currently active. You can earn free Coins from daily check-ins, practice goals, and eligible referrals.',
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

  const isMinorBlocked = Boolean(ctx.user.isMinor && ctx.user.minorTopUpAllowed === false);
  const packs = ctx.commerce?.packs ?? (ctx.wallet.cheapestPack ? [{ ...ctx.wallet.cheapestPack, badgeEn: null, badgeHi: null, coinsPerRupee: Math.round(((ctx.wallet.cheapestPack.coins + ctx.wallet.cheapestPack.bonusCoins) / Math.max(1, ctx.wallet.cheapestPack.pricePaise / 100)) * 10) / 10 }] : []);

  if (activeShortfall && activeShortfall.verifiedPriceCoins > ctx.wallet.availableCoins) {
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
    const summary = hi ? ctx.referral.termsSummaryHi : ctx.referral.termsSummaryEn;
    parts.push(
      summary ||
        (hi
          ? `आपका रेफ़रल कोड ${ctx.referral.code} है। साझा करने से पहले रेफ़रल पेज पर लागू शर्तें और पात्रता देखें।`
          : `Your referral code is ${ctx.referral.code}. Review the current terms and eligibility on the referral page before sharing.`),
    );
  }

  const canTopUp = !isMinorBlocked && ctx.wallet.topUpEnabled;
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
  _settings: PetConfig,
  now = Date.now(),
): PetMicroEvent {
  const balance = ctx ? ctx.wallet.availableCoins : intent.availableCoins;
  const need = Math.max(1, intent.verifiedPriceCoins - balance);
  const titleEn = intent.titleEn;
  const titleHi = intent.titleHi || intent.titleEn;
  const packs = ctx?.commerce?.packs ?? (ctx?.wallet.cheapestPack ? [{ ...ctx.wallet.cheapestPack, badgeEn: null, badgeHi: null, coinsPerRupee: 0 }] : []);
  const coverPack = packs.find((p) => p.coins + p.bonusCoins >= need) ?? packs[0];
  const isMinorBlocked = Boolean(ctx?.user.isMinor && ctx.user.minorTopUpAllowed === false);
  const packEn =
    !isMinorBlocked && ctx?.wallet.topUpEnabled && coverPack
      ? ` Recommended pack: ${coverPack.coins}${coverPack.bonusCoins > 0 ? `+${coverPack.bonusCoins}` : ''} Coins for ${formatRupees(coverPack.pricePaise)}.`
      : '';
  const packHi =
    !isMinorBlocked && ctx?.wallet.topUpEnabled && coverPack
      ? ` उपयुक्त पैक: ${formatRupees(coverPack.pricePaise)} में ${coverPack.coins}${coverPack.bonusCoins > 0 ? `+${coverPack.bonusCoins}` : ''} कॉइन।`
      : '';
  const freeEn = ctx?.dailyRewards?.dailyClaimable ? ` You can also claim +${ctx.dailyRewards.nextDailyCoins} Coins via daily check-in.` : '';
  const freeHi = ctx?.dailyRewards?.dailyClaimable ? ` आज के चेक-इन से +${ctx.dailyRewards.nextDailyCoins} मुफ़्त कॉइन भी ले सकते हैं।` : '';

  return {
    id: `shortfall:${intent.kind}:${intent.slugOrId}:${now}`,
    ruleId: 'coin_shortfall_detected',
    priority: 36,
    dedupeKey: `shortfall:${intent.kind}:${intent.slugOrId}:${need}`,
    createdAt: now,
    expiresAt: now + 3 * 60_000,
    animation: 'Thinking',
    explicitUserIntent: true,
    actionId: !isMinorBlocked && ctx?.wallet.topUpEnabled ? 'SHOW_TOPUP_OPTIONS' : 'OPEN_WALLET',
    messageEn: isMinorBlocked
      ? `"${titleEn}" costs ${intent.verifiedPriceCoins} Coins and your earned balance is ${balance} Coins (${need} short). Earn more through daily rewards, referrals or free contests.${freeEn}`
      : `"${titleEn}" requires ${intent.verifiedPriceCoins} Coins; your balance is ${balance} Coins (${need} short).${packEn}${freeEn}`,
    messageHi: isMinorBlocked
      ? `"${titleHi}" के लिए ${intent.verifiedPriceCoins} कॉइन चाहिए; आपके पास ${balance} कॉइन हैं (${need} कम)। दैनिक इनाम, मुफ़्त टेस्ट या रेफ़रल से कॉइन कमाएँ।${freeHi}`
      : `"${titleHi}" के लिए ${intent.verifiedPriceCoins} कॉइन चाहिए; अभी ${balance} कॉइन हैं (${need} कम)।${packHi}${freeHi}`,
    ...(!isMinorBlocked && ctx?.wallet.topUpEnabled
      ? {
          actionLabelEn: 'Top Up Coins',
          actionLabelHi: 'टॉप-अप करें',
          actionRoute: `/wallet/topup?returnTo=${encodeURIComponent(intent.returnTo)}`,
          secondaryActionLabelEn: ctx?.referral.enabled ? 'Free Coins / Referral' : 'Wallet',
          secondaryActionLabelHi: ctx?.referral.enabled ? 'मुफ़्त कॉइन / रेफ़रल' : 'वॉलेट',
          secondaryActionRoute: ctx?.referral.enabled ? '/wallet/referral' : '/wallet',
        }
      : {
          actionLabelEn: 'Earn Free Coins',
          actionLabelHi: 'मुफ़्त कॉइन कमाएँ',
          actionRoute: ctx?.referral.enabled ? '/wallet/referral' : '/wallet',
        }),
    trackClickEvent: 'topup_clicked',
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

export function ruleById(settings: PetConfig, id: PetMicroEventId) {
  return settings.eventRules.find((r) => r.id === id);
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
    if (fresh) {
      const rule = ruleById(settings, 'notification_arrived');
      const title = fresh.titleEn;
      const titleHi = fresh.titleHi || fresh.titleEn;
      const msgEn =
        ctx.notifications.unreadCount > 1
          ? `${ctx.notifications.unreadCount} new notifications — latest: ${title}`
          : rule?.en
            ? renderPetTemplate(rule.en, { title, count: ctx.notifications.unreadCount })
            : renderPetTemplate(settings.customStrings.notificationEn, { title, count: ctx.notifications.unreadCount });
      const msgHi =
        ctx.notifications.unreadCount > 1
          ? `${ctx.notifications.unreadCount} नई सूचनाएँ — ताज़ा: ${titleHi}`
          : rule?.hi
            ? renderPetTemplate(rule.hi, { title: titleHi, count: ctx.notifications.unreadCount })
            : renderPetTemplate(settings.customStrings.notificationHi, { title: titleHi, count: ctx.notifications.unreadCount });
      events.push({
        id: `notif:${fresh.id}`,
        ruleId: 'notification_arrived',
        priority: rule?.priority ?? 24,
        dedupeKey: `notif:${fresh.id}`,
        createdAt: now,
        expiresAt: now + 3 * 60_000,
        animation: 'Idle_and_Blinking',
        messageEn: msgEn,
        messageHi: msgHi,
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
    events.push({
      id: `comp:${imminent.slug}`,
      ruleId: urgent ? 'competition_urgent' : 'competition_approaching',
      priority: rule?.priority ?? (urgent ? 32 : 26),
      dedupeKey: `comp:${imminent.slug}:${urgent ? 'u' : 's'}`,
      createdAt: now,
      expiresAt: now + 5 * 60_000,
      animation: rule?.animation ?? 'Corner_Peeking',
      messageEn: rule?.en
        ? renderPetTemplate(rule.en, { title: imminent.titleEn, minutes: imminent.minutesUntilStart })
        : `${imminent.titleEn} starts in ${imminent.minutesUntilStart} min. Review rules before joining.`,
      messageHi: rule?.hi
        ? renderPetTemplate(rule.hi, { title: imminent.titleHi || imminent.titleEn, minutes: imminent.minutesUntilStart })
        : `${imminent.titleHi || imminent.titleEn} ${imminent.minutesUntilStart} मिनट में शुरू होने वाला है।`,
      actionLabelEn: 'Open contest',
      actionLabelHi: 'प्रतियोगिता देखें',
      actionRoute: `/tournament/${imminent.slug}`,
      dismissCategory: 'competition',
      trackClickEvent: 'contest_clicked',
      peekZone: 'lower-right',
    });
  }

  // 3. Level-up / Daily goal / Personal best celebrations across refreshes.
  if (prevContext && settings.celebrate) {
    if (ctx.user.level > prevContext.user.level) {
      const rule = ruleById(settings, 'level_up');
      events.push({
        id: `lvl:${ctx.user.level}`,
        ruleId: 'level_up',
        priority: rule?.priority ?? 30,
        dedupeKey: `lvl:${ctx.user.level}`,
        createdAt: now,
        expiresAt: now + 2 * 60_000,
        animation: 'Celebration',
        messageEn: renderPetTemplate(settings.customStrings.celebrateLevelEn, { level: ctx.user.level, xp: ctx.user.xp }),
        messageHi: renderPetTemplate(settings.customStrings.celebrateLevelHi, { level: ctx.user.level, xp: ctx.user.xp }),
      });
    } else if (ctx.user.goalCompletedToday && !prevContext.user.goalCompletedToday) {
      const rule = ruleById(settings, 'daily_goal_completed');
      events.push({
        id: `goal:${now}`,
        ruleId: 'daily_goal_completed',
        priority: rule?.priority ?? 27,
        dedupeKey: `goal:${ctx.user.dailyGoalQuestions}:${ctx.user.answeredToday}`,
        createdAt: now,
        expiresAt: now + 2 * 60_000,
        animation: 'Celebration',
        messageEn: renderPetTemplate(settings.customStrings.celebrateGoalEn, { goal: ctx.user.dailyGoalQuestions }),
        messageHi: renderPetTemplate(settings.customStrings.celebrateGoalHi, { goal: ctx.user.dailyGoalQuestions }),
      });
    } else if (
      ctx.learning.testsCompleted > prevContext.learning.testsCompleted &&
      ctx.learning.isLatestPersonalBest &&
      ctx.learning.lastScorePercent !== null
    ) {
      const rule = ruleById(settings, 'personal_best');
      events.push({
        id: `best:${ctx.learning.testsCompleted}`,
        ruleId: 'personal_best',
        priority: rule?.priority ?? 28,
        dedupeKey: `best:${ctx.learning.testsCompleted}:${ctx.learning.lastScorePercent}`,
        createdAt: now,
        expiresAt: now + 2 * 60_000,
        animation: 'Celebration',
        messageEn: renderPetTemplate(settings.customStrings.celebrateBestEn, { percent: ctx.learning.lastScorePercent }),
        messageHi: renderPetTemplate(settings.customStrings.celebrateBestHi, { percent: ctx.learning.lastScorePercent }),
      });
    }
  }

  // 4. Unfinished attempt reminder.
  if (settings.recommendations && ctx.learning.unfinishedAttempt) {
    const a = ctx.learning.unfinishedAttempt;
    const rule = ruleById(settings, 'unfinished_activity');
    events.push({
      id: `unfinished:${a.attemptId}`,
      ruleId: 'unfinished_activity',
      priority: rule?.priority ?? 18,
      dedupeKey: `unfinished:${a.attemptId}`,
      createdAt: now,
      expiresAt: now + 3 * 60_000,
      animation: rule?.animation ?? 'Corner_Peeking',
      messageEn: rule?.en
        ? renderPetTemplate(rule.en, { title: a.titleEn })
        : `You have an unfinished test: ${a.titleEn} (${a.answered}/${a.total}).`,
      messageHi: rule?.hi
        ? renderPetTemplate(rule.hi, { title: a.titleHi || a.titleEn })
        : `आपका एक टेस्ट अधूरा है: ${a.titleHi || a.titleEn} (${a.answered}/${a.total})।`,
      actionLabelEn: 'Continue test',
      actionLabelHi: 'टेस्ट जारी रखें',
      actionRoute: `/exam/${a.attemptId}`,
      peekZone: 'middle-right',
    });
  }

  // Stop marketing/funnel nudges cleanly if recommendations are disabled or cooldowns apply.
  if (!settings.recommendations || !settings.autonomyEnabled) {
    return events;
  }

  // A featured activity and a behavioral persona are not purchase intent.
  // Shortfall assistance belongs to the selected activity's verified entry flow.
  // Do not derive a purchase requirement from a background context refresh.

  // 6. Active Ads & Event Ads Spotlight promotion.
  const activeAd = ctx.promotions?.ads?.find((a) => !profile?.clickedAdIds.includes(a.id));
  if (
    activeAd &&
    (!profile || !isCategoryCoolingDown(profile, 'ad_promoted', 30 * 60_000, now))
  ) {
    const adRoute = adActionRoute(activeAd);
    const adTitleEn = activeAd.titleEn;
    const adTitleHi = activeAd.titleHi || activeAd.titleEn;
    const rule = ruleById(settings, 'ad_promoted');
    events.push({
      id: `ad:${activeAd.id}`,
      ruleId: 'ad_promoted',
      priority: rule?.priority ?? 19,
      dedupeKey: `ad:${activeAd.id}`,
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: currentRoute === '/home' ? 'Pointing_Left' : rule?.animation ?? 'Corner_Peeking',
      messageEn: `Spotlight event, ${ctx.user.firstName}: "${adTitleEn}"${activeAd.subtitleEn ? ` — ${activeAd.subtitleEn}` : ''}. Review the details and participation conditions.`,
      messageHi: `${ctx.user.firstName}, विशेष इवेंट देखें: "${adTitleHi}"${activeAd.subtitleHi ? ` — ${activeAd.subtitleHi}` : ''}। विवरण और भागीदारी की शर्तें देखें।`,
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

  // 7. Gradual coin & reward discovery for new / growing learners (slowly, step by step, always skippable).
  if (
    ctx.wallet.enabled &&
    profile &&
    profile.coinStage < 3 &&
    !isCategoryCoolingDown(profile, 'coin_stage', 10 * 60_000, now)
  ) {
    const rule = ruleById(settings, 'coin_stage_intro');
    if (profile.coinStage === 0) {
      events.push({
        id: 'coin:stage0',
        ruleId: 'coin_stage_intro',
        priority: rule?.priority ?? 15,
        dedupeKey: 'coin:stage0',
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: 'Thinking',
        messageEn: `Hey ${ctx.user.firstName}, see those gold Coins? Complete tests & invite friends to earn free Coins, or use Coins to enter prize Olympiads!`,
        messageHi: `${ctx.user.firstName}, ऊपर सुनहरे कॉइन देख रहे हैं? टेस्ट और रेफ़रल से मुफ़्त कॉइन कमाएँ, या उनसे इनामी ओलंपियाड खेलें!`,
        actionLabelEn: 'See Coin Guide',
        actionLabelHi: 'कॉइन गाइड देखें',
        actionRoute: '/wallet/guide',
        ...(ctx.referral.enabled
          ? {
              secondaryActionLabelEn: 'Free Coins',
              secondaryActionLabelHi: 'मुफ़्त कॉइन',
              secondaryActionRoute: '/wallet/referral',
            }
          : {}),
        dismissCategory: 'coin_stage',
        trackClickEvent: 'coin_stage_advanced',
      });
    } else if (profile.coinStage === 1 && ctx.referral.enabled) {
      events.push({
        id: 'coin:stage1',
        ruleId: 'coin_stage_intro',
        priority: rule?.priority ?? 15,
        dedupeKey: 'coin:stage1',
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: 'Pointing_Left',
        messageEn: `Explore referrals and review current qualifying actions, limits and reward eligibility before sharing code ${ctx.referral.code || ''}.`,
        messageHi: `कोड ${ctx.referral.code || ''} साझा करने से पहले रेफ़रल की लागू शर्तें, सीमाएँ और इनाम की पात्रता देखें।`,
        actionLabelEn: 'Refer & Earn',
        actionLabelHi: 'रेफ़र और कमाएँ',
        actionRoute: '/wallet/referral',
        dismissCategory: 'coin_stage',
        trackClickEvent: 'referral_clicked',
      });
    } else if (profile.coinStage === 2) {
      events.push({
        id: 'coin:stage2',
        ruleId: 'coin_stage_intro',
        priority: rule?.priority ?? 15,
        dedupeKey: 'coin:stage2',
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: 'Thinking',
        messageEn: `${ctx.user.firstName}, Earned Coins (from winning battles & referrals) can be redeemed in Rewards & UPI payouts! Purchased Coins open paid contests.`,
        messageHi: `${ctx.user.firstName}, जीते और रेफ़रल से कमाए कॉइन इनाम और UPI निकासी में बदल सकते हैं! खरीदे कॉइन से पेड प्रतियोगिताएँ खुलती हैं।`,
        actionLabelEn: 'Explore Rewards',
        actionLabelHi: 'इनाम देखें',
        actionRoute: '/wallet/rewards',
        ...(ctx.wallet.topUpEnabled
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

  // 8. Compete & 1v1 Duel / Olympiad invite when user is idle or post-practice.
  const openContest = ctx.competitions.featuredContests?.find((c) => !c.registered);
  if (
    (openContest || ctx.duels.enabled) &&
    (!profile || !isCategoryCoolingDown(profile, 'duel_invite', 35 * 60_000, now))
  ) {
    const rule = ruleById(settings, 'duel_invite');
    if (openContest) {
      const cTitleEn = openContest.titleEn;
      const cTitleHi = openContest.titleHi || openContest.titleEn;
      const feeEn = openContest.entryMode === 'FREE' ? 'Free entry' : `${openContest.entryCoins} Coins entry`;
      const feeHi = openContest.entryMode === 'FREE' ? 'मुफ़्त प्रवेश' : `${openContest.entryCoins} कॉइन शुल्क`;
      events.push({
        id: `contest:invite:${openContest.slug}`,
        ruleId: 'duel_invite',
        priority: rule?.priority ?? 17,
        dedupeKey: `contest:invite:${openContest.slug}`,
        createdAt: now,
        expiresAt: now + 4 * 60_000,
        animation: rule?.animation ?? 'Pointing_Right',
        messageEn: `${ctx.user.firstName}, "${cTitleEn}" [${openContest.format}] is open (${feeEn}, ${openContest.questionCount} Qs)! Ready to compete?`,
        messageHi: `${ctx.user.firstName}, "${cTitleHi}" [${openContest.format}] खुला है (${feeHi}, ${openContest.questionCount} प्रश्न)! क्या मुकाबला करेंगे?`,
        actionLabelEn: 'View Rules & Join',
        actionLabelHi: 'नियम देखें और जुड़ें',
        actionRoute: `/tournament/${openContest.slug}`,
        ...(ctx.duels.enabled
          ? {
              secondaryActionLabelEn: 'Play 1v1 Battle',
              secondaryActionLabelHi: '1v1 खेलें',
              secondaryActionRoute: '/arena?tab=duels',
            }
          : {}),
        dismissCategory: 'duel_invite',
        trackClickEvent: 'contest_clicked',
      });
    } else if (ctx.duels.enabled) {
      events.push({
        id: 'duel:quick',
        ruleId: 'duel_invite',
        priority: rule?.priority ?? 17,
        dedupeKey: `duel:quick:${currentRoute}`,
        createdAt: now,
        expiresAt: now + 3 * 60_000,
        animation: rule?.animation ?? 'Pointing_Right',
        messageEn: `Challenge a peer in a fast 5-question 1v1 Battle (${ctx.duels.rating} rating · ${ctx.duels.tierName}) and climb the Leagues!`,
        messageHi: `तेज़ 5-प्रश्नों के 1v1 मुकाबले में हिस्सा लें (${ctx.duels.rating} रेटिंग · ${ctx.duels.tierNameHi}) और लीग में ऊपर चढ़ें!`,
        actionLabelEn: 'Start 1v1 Battle',
        actionLabelHi: '1v1 शुरू करें',
        actionRoute: '/arena?tab=duels',
        dismissCategory: 'duel_invite',
        trackClickEvent: 'duel_clicked',
      });
    }
  }

  // 9. Referral prompt when enabled after first activity (never promises unverified lifetime rewards).
  if (
    ctx.referral.enabled &&
    ctx.referral.totalFriends === 0 &&
    ctx.learning.testsCompleted >= 1 &&
    (!profile || !isCategoryCoolingDown(profile, 'referral_prompt', 4 * 3600_000, now))
  ) {
    const rule = ruleById(settings, 'referral_prompt');
    const enShare = buildReferralSharePayload(ctx, false);
    events.push({
      id: 'referral:nudge',
      ruleId: 'referral_prompt',
      priority: rule?.priority ?? 13,
      dedupeKey: 'referral:nudge',
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: rule?.animation ?? 'Pointing_Left',
      actionId: 'SHOW_REFERRAL_PROGRAM',
      messageEn:
        ctx.referral.termsSummaryEn ||
        `${ctx.user.firstName}, you can explore the referral program and its current eligibility terms before choosing to invite friends.`,
      messageHi:
        ctx.referral.termsSummaryHi ||
        `${ctx.user.firstName}, दोस्तों को आमंत्रित करने से पहले रेफ़रल कार्यक्रम और उसकी लागू पात्रता शर्तें देखें।`,
      actionLabelEn: 'Invite Friends',
      actionLabelHi: 'दोस्तों को बुलाएँ',
      actionRoute: '/wallet/referral',
      ...(enShare.code ? { copyText: enShare.code, copyLabelEn: 'Copy code', copyLabelHi: 'कोड कॉपी करें' } : {}),
      ...(enShare.shareText ? { shareText: enShare.shareText } : {}),
      dismissCategory: 'referral_prompt',
      trackClickEvent: 'referral_clicked',
    });
  }

  // 10. Inactive study streak recovery nudge (encouraging, never guilt-tripping).
  if (
    ctx.learning.daysSinceLastActivity !== null &&
    ctx.learning.daysSinceLastActivity >= 2 &&
    (!profile || !isCategoryCoolingDown(profile, 'idle_practice_nudge', 6 * 3600_000, now))
  ) {
    const rule = ruleById(settings, 'idle_practice_nudge');
    events.push({
      id: 'idle:practice',
      ruleId: 'idle_practice_nudge',
      priority: rule?.priority ?? 6,
      dedupeKey: `idle:${ctx.learning.daysSinceLastActivity}`,
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: rule?.animation ?? 'Corner_Peeking',
      messageEn: `${ctx.user.firstName}, it’s been ${ctx.learning.daysSinceLastActivity} days! A quick 1v1 or 5-min mock test builds your streak right back.`,
      messageHi: `${ctx.user.firstName}, ${ctx.learning.daysSinceLastActivity} दिन हो गए! सिर्फ 5 मिनट का टेस्ट या 1v1 मुकाबला आपकी स्ट्रीक वापस लाता है।`,
      actionLabelEn: 'Quick Practise',
      actionLabelHi: 'तुरंत अभ्यास',
      actionRoute: '/store',
      dismissCategory: 'idle_practice_nudge',
      peekZone: 'lower-right',
    });
  }

  // 11. Daily check-in free coin reward discovery.
  if (
    ctx.dailyRewards?.enabled &&
    ctx.dailyRewards.dailyClaimable &&
    ctx.dailyRewards.nextDailyCoins > 0 &&
    (!profile || !isCategoryCoolingDown(profile, 'daily_reward_hint', 6 * 3600_000, now))
  ) {
    const rule = ruleById(settings, 'daily_reward_hint');
    events.push({
      id: `daily:${ctx.dailyRewards.streakCount}`,
      ruleId: 'daily_reward_hint',
      priority: rule?.priority ?? 20,
      dedupeKey: `daily:${ctx.dailyRewards.streakCount}:${ctx.dailyRewards.nextDailyCoins}`,
      createdAt: now,
      expiresAt: now + 4 * 60_000,
      animation: rule?.animation ?? 'Celebration',
      messageEn: renderPetTemplate(
        rule?.en || 'Your daily check-in reward ({{coins}} Coins) is ready to claim!',
        { coins: ctx.dailyRewards.nextDailyCoins },
      ),
      messageHi: renderPetTemplate(
        rule?.hi || 'आपका आज का दैनिक इनाम ({{coins}} कॉइन) लेने के लिए तैयार है!',
        { coins: ctx.dailyRewards.nextDailyCoins },
      ),
      actionLabelEn: 'Open Home',
      actionLabelHi: 'होम देखें',
      actionRoute: '/home',
      dismissCategory: 'daily_reward_hint',
    });
  }

  // 12. Pending / failed order recovery when inspecting wallet or orders.
  if (
    ctx.commerce?.pendingOrFailedOrder &&
    (currentRoute.startsWith('/wallet') || currentRoute.startsWith('/orders')) &&
    (!profile || !isCategoryCoolingDown(profile, 'checkout_resumed', 20 * 60_000, now))
  ) {
    const o = ctx.commerce.pendingOrFailedOrder;
    const isFailed = o.status === 'FAILED';
    events.push({
      id: `order:recover:${o.id}`,
      ruleId: isFailed ? 'payment_failed' : 'checkout_resumed',
      priority: isFailed ? 27 : 22,
      dedupeKey: `order:recover:${o.id}:${o.status}`,
      createdAt: now,
      expiresAt: now + 5 * 60_000,
      animation: 'Thinking',
      actionId: 'RESUME_CHECKOUT',
      messageEn: isFailed
        ? `Your payment for "${o.descriptionEn}" (${formatRupees(o.amountPaise)}) failed. Open the order to verify or safely retry.`
        : `Checkout for "${o.descriptionEn}" (${formatRupees(o.amountPaise)}) is awaiting payment completion.`,
      messageHi: isFailed
        ? `"${o.descriptionEn}" (${formatRupees(o.amountPaise)}) का भुगतान विफल रहा। स्थिति जाँचने या पुनः प्रयास करने के लिए ऑर्डर खोलें।`
        : `"${o.descriptionEn}" (${formatRupees(o.amountPaise)}) का चेकआउट अभी लंबित है।`,
      actionLabelEn: 'Open Order',
      actionLabelHi: 'ऑर्डर देखें',
      actionRoute: `/orders/${o.id}`,
      dismissCategory: 'checkout_resumed',
    });
  }

  // 13. Server-authorized active growth campaigns (always gated by promotionDecision & frequency budget).
  for (const camp of ctx.promotionAuth?.campaigns ?? []) {
    if (profile && isCategoryCoolingDown(profile, `camp:${camp.id}`, camp.cooldownSeconds * 1000, now)) {
      continue;
    }
    const vars = {
      name: ctx.user.firstName,
      coins: ctx.wallet.availableCoins,
      exam: ctx.user.examNames[0]?.en ?? '',
    };
    events.push({
      id: `camp:${camp.id}`,
      ruleId: 'campaign_impression',
      priority: camp.priority,
      dedupeKey: `camp:${camp.id}`,
      createdAt: now,
      expiresAt: now + 6 * 60_000,
      animation: 'Pointing_Left',
      actionId: camp.actionId,
      campaignId: camp.id,
      messageEn: renderPetTemplate(camp.bodyEn, vars),
      messageHi: renderPetTemplate(camp.bodyHi, vars),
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

  return events;
}

/** Explicitly requested discovery uses existing published banners, never ad rewards. */
export function buildAdvertisementAdvice(ctx: PetContextDto | null, hi: boolean): PetAdvice {
  const ad = ctx?.promotions.ads.find((item) => Boolean(adActionRoute(item)));
  if (!ad) return { text: hi ? 'अभी कोई उपलब्ध प्रचार नहीं मिला। बाद में फिर देखें।' : 'No available promotions were found. You can check again later.' };
  return {
    text: hi
      ? `प्रचार: ${ad.titleHi || ad.titleEn}${ad.subtitleHi ? ` — ${ad.subtitleHi}` : ''}। कीमत और पात्रता की शर्तें विवरण पेज पर देखें।`
      : `Promotion: ${ad.titleEn}${ad.subtitleEn ? ` — ${ad.subtitleEn}` : ''}. Review prices and eligibility on the details page.`,
    actionLabel: hi ? 'विवरण देखें' : 'View details',
    actionRoute: adActionRoute(ad),
  };
}
