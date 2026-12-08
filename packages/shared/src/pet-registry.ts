export type PetRouteMode = 'blocked' | 'quiet_help_only' | 'contextual_full';
export type PetRouteTheme = 'light' | 'dark';
export type PetAiGuidePageKey = 'home' | 'practice' | 'arena' | 'wallet';

export interface PetPageAnchorSpec {
  id: string;
  labelEn: string;
  labelHi: string;
  conditional?: boolean;
  subTab?: string;
}

export interface PetPageRegistryEntry {
  routePattern: string;
  pageKey: string;
  aiGuideKey?: PetAiGuidePageKey;
  theme: PetRouteTheme;
  mode: PetRouteMode;
  titleEn: string;
  titleHi: string;
  subTabs?: readonly string[];
  anchors: readonly PetPageAnchorSpec[];
}

function anchor(id: string, labelEn: string, labelHi: string, conditional = false, subTab?: string): PetPageAnchorSpec {
  return subTab ? { id, labelEn, labelHi, conditional, subTab } : { id, labelEn, labelHi, conditional };
}

export const PET_PAGE_REGISTRY: readonly PetPageRegistryEntry[] = [
  {
    routePattern: '/',
    pageKey: 'index',
    theme: 'light',
    mode: 'blocked',
    titleEn: 'Launch Redirect',
    titleHi: 'प्रारंभ',
    anchors: [],
  },
  {
    routePattern: '/intro',
    pageKey: 'intro',
    theme: 'light',
    mode: 'blocked',
    titleEn: 'Welcome Intro',
    titleHi: 'परिचय',
    anchors: [],
  },
  {
    routePattern: '/login',
    pageKey: 'login',
    theme: 'light',
    mode: 'blocked',
    titleEn: 'Sign In',
    titleHi: 'लॉगिन',
    anchors: [],
  },
  {
    routePattern: '/register',
    pageKey: 'register',
    theme: 'light',
    mode: 'blocked',
    titleEn: 'Create Account',
    titleHi: 'पंजीकरण',
    anchors: [],
  },
  {
    routePattern: '/phone',
    pageKey: 'phone',
    theme: 'light',
    mode: 'blocked',
    titleEn: 'Phone Verification',
    titleHi: 'फ़ोन सत्यापन',
    anchors: [],
  },
  {
    routePattern: '/+not-found',
    pageKey: 'not_found',
    theme: 'light',
    mode: 'blocked',
    titleEn: 'Page Not Found',
    titleHi: 'पेज नहीं मिला',
    anchors: [],
  },
  {
    routePattern: '/onboarding',
    pageKey: 'onboarding',
    theme: 'dark',
    mode: 'quiet_help_only',
    titleEn: 'Profile Setup',
    titleHi: 'प्रोफ़ाइल सेटअप',
    anchors: [
      anchor('onboarding.overview', 'Onboarding overview', 'सेटअप विवरण'),
      anchor('onboarding.back', 'Back step button', 'पिछला कदम', true),
      anchor('onboarding.language', 'App language', 'भाषा चुनें'),
      anchor('onboarding.audience', 'Study category', 'अध्ययन श्रेणी'),
      anchor('onboarding.details', 'Exam & profile details', 'परीक्षा व विवरण'),
      anchor('onboarding.dob', 'Date of birth & age rule', 'जन्मतिथि व आयु नियम', true),
      anchor('onboarding.goal', 'Daily question goal', 'दैनिक लक्ष्य', true),
      anchor('onboarding.invite', 'Invite code field', 'रेफ़रल कोड', true),
      anchor('onboarding.submit', 'Complete setup button', 'सेटअप पूरा करें बटन'),
    ],
  },
  {
    routePattern: '/join',
    pageKey: 'join',
    theme: 'light',
    mode: 'quiet_help_only',
    titleEn: 'Referral Invite',
    titleHi: 'रेफ़रल निमंत्रण',
    anchors: [
      anchor('join.overview', 'Invite card', 'निमंत्रण कार्ड'),
      anchor('join.continue', 'Continue with invite code', 'कोड के साथ आगे बढ़ें'),
    ],
  },
  {
    routePattern: '/home',
    pageKey: 'home',
    aiGuideKey: 'home',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Home Dashboard',
    titleHi: 'होम डैशबोर्ड',
    anchors: [
      anchor('home.overview', 'Home guide button', 'होम गाइड बटन'),
      anchor('home.greeting', 'Greeting header', 'स्वागत शीर्षक'),
      anchor('home.xp', 'XP & Level badge', 'XP और स्तर'),
      anchor('home.notifications', 'Notifications bell', 'सूचना घंटी'),
      anchor('home.coins', 'Coin balance pill', 'कॉइन बैलेंस'),
      anchor('home.coinGuide', 'Coin guide shortcut', 'कॉइन गाइड'),
      anchor('home.hero_carousel', 'Featured highlights carousel', 'विशेष मुख्य झलक', true),
      anchor('home.hero_controls', 'Featured carousel controls', 'कैरोसेल नियंत्रण', true),
      anchor('home.wallet_strip', 'Wallet quick strip', 'वॉलेट पट्टी', true),
      anchor('home.wallet', 'Open Coin Wallet', 'वॉलेट खोलें', true),
      anchor('home.topup', 'Top up Coins shortcut', 'कॉइन जोड़ें', true),
      anchor('home.rewards_link', 'Open Coin Rewards', 'इनाम स्टोर खोलें', true),
      anchor('home.referral', 'Refer & Earn summary', 'रेफ़र और कमाएँ', true),
      anchor('home.quick_actions', 'Quick study actions', 'त्वरित विकल्प'),
      anchor('home.practice', 'Practice tests shortcut', 'अभ्यास टेस्ट', true),
      anchor('home.contest', 'Contests shortcut', 'प्रतियोगिता', true),
      anchor('home.battle', '1v1 Battles shortcut', '1v1 मुकाबले', true),
      anchor('home.mistakes', 'Fix mistakes shortcut', 'गलतियाँ सुधारें', true),
      anchor('home.results', 'My tests & results shortcut', 'मेरे टेस्ट', true),
      anchor('home.continue_card', 'Continue open attempt or series', 'अधूरा टेस्ट जारी रखें', true),
      anchor('home.daily_progress', 'Daily question goal', 'दैनिक लक्ष्य प्रगति'),
      anchor('home.learning_practice', 'Recommended next study step', 'सुझाया गया अभ्यास'),
      anchor('home.rewards', 'Daily check-in reward', 'दैनिक चेक-इन इनाम', true),
      anchor('home.rewards_claim', 'Claim daily check-in button', 'दैनिक कॉइन पाएँ', true),
      anchor('home.goal', 'Next reward target', 'अगला इनाम लक्ष्य', true),
      anchor('home.event_ads', 'Event spotlight banners', 'इवेंट बैनर', true),
      anchor('home.banners', 'Home promotional banners', 'विशेष अभियान', true),
      anchor('home.tournaments', 'Upcoming contests rail', 'आगामी प्रतियोगिताएँ'),
      anchor('home.tournaments_all', 'See all contests link', 'सभी प्रतियोगिताएँ देखें', true),
      anchor('home.missions', 'Today’s missions', 'आज के मिशन'),
      anchor('home.exams', 'Practice by exam grid', 'परीक्षा अनुसार अभ्यास'),
      anchor('home.leaderboard', 'Leaderboard highlight', 'लीडरबोर्ड', true),
      anchor('home.push', 'Notification permission card', 'सूचना अनुमति कार्ड', true),
      anchor('home.push_actions', 'Enable notifications controls', 'सूचना अनुमति बटन', true),
      anchor('home.retry', 'Reload home data button', 'पुनः प्रयास बटन', true),
      anchor('nav.bar', 'Navigation bar', 'नेविगेशन बार'),
      anchor('nav.home', 'Home tab', 'होम टैब'),
      anchor('nav.arena', 'Compete tab', 'प्रतियोगिता टैब', true),
      anchor('nav.tests', 'My Tests tab', 'मेरे टेस्ट टैब'),
      anchor('nav.store', 'Practice tab', 'अभ्यास टैब', true),
      anchor('nav.profile', 'Profile tab', 'प्रोफ़ाइल टैब'),
    ],
  },
  {
    routePattern: '/store',
    pageKey: 'practice',
    aiGuideKey: 'practice',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Practice Store',
    titleHi: 'अभ्यास स्टोर',
    anchors: [
      anchor('store.overview', 'Practice Store header', 'अभ्यास स्टोर शीर्षक'),
      anchor('store.back', 'Back to marketplace', 'मार्केटप्लेस पर लौटें', true),
      anchor('store.wallet', 'Available Coin balance', 'उपलब्ध कॉइन', true),
      anchor('store.saved', 'Bookmarked series', 'सहेजी गई सीरीज़', true),
      anchor('store.filters', 'Search & filter controls', 'खोज और फ़िल्टर'),
      anchor('store.searchSuggestions', 'Recent & popular searches', 'हाल व लोकप्रिय खोज', true),
      anchor('store.quickFilters', 'Quick pricing & type filters', 'त्वरित फ़िल्टर', true),
      anchor('store.filterSheet', 'Filter & Sort modal', 'फ़िल्टर पैनल', true),
      anchor('store.carousel', 'Featured promotions carousel', 'विशेष अभियान कैरोसेल', true),
      anchor('store.exams', 'Shop by exam strip', 'परीक्षा अनुसार खोजें', true),
      anchor('store.examsModal', 'All exams modal', 'सभी परीक्षाएँ', true),
      anchor('store.events', 'Limited-time discount events', 'सीमित समय के ऑफ़र', true),
      anchor('store.recent', 'Recently viewed shelf', 'हाल ही में देखे गए', true),
      anchor('store.recommended', 'Recommended for you', 'आपके लिए सुझाव', true),
      anchor('store.offers', 'Best offers shelf', 'सर्वश्रेष्ठ ऑफ़र', true),
      anchor('store.within_balance', 'Within your Coin balance', 'आपके कॉइन में उपलब्ध', true),
      anchor('store.trending', 'Trending series shelf', 'लोकप्रिय सीरीज़', true),
      anchor('store.free', 'Free practice series', 'मुफ़्त अभ्यास सीरीज़', true),
      anchor('store.new', 'New releases shelf', 'नई सीरीज़', true),
      anchor('store.pathways', 'Exam pathways shelf', 'परीक्षा पथ', true),
      anchor('store.browse', 'Browse full catalog', 'पूरा कैटलॉग देखें', true),
      anchor('store.browse.results', 'Filtered test series results', 'फ़िल्टर किए परिणाम', true),
      anchor('store.seriesCard', 'Test series product card', 'टेस्ट सीरीज़ कार्ड', true),
      anchor('store.retry', 'Reload store button', 'पुनः प्रयास बटन', true),
    ],
  },
  {
    routePattern: '/series/:slug',
    pageKey: 'series_detail',
    aiGuideKey: 'practice',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Test Series Details',
    titleHi: 'टेस्ट सीरीज़ विवरण',
    anchors: [
      anchor('series.overview', 'Series page header', 'सीरीज़ शीर्षक'),
      anchor('series.back', 'Back button', 'वापस जाएँ', true),
      anchor('series.bookmark', 'Save or bookmark series', 'सीरीज़ सहेजें', true),
      anchor('series.hero', 'Series summary & sample paper', 'सीरीज़ सारांश और सैंपल'),
      anchor('series.discount', 'Active sale discount card', 'सक्रिय सेल छूट', true),
      anchor('series.status', 'Enrollment validity status', 'नामांकन स्थिति', true),
      anchor('series.description', 'Overview & details', 'विवरण'),
      anchor('series.features', 'Included study features', 'शामिल सुविधाएँ'),
      anchor('series.coupon', 'Apply coupon code card', 'कूपन कोड लागू करें', true),
      anchor('series.tests', 'Included mock papers', 'शामिल मॉक टेस्ट'),
      anchor('series.purchase', 'Pricing & coupon breakdown', 'मूल्य और कूपन विवरण', true),
      anchor('series.buyButton', 'Unlock series action', 'अनलॉक बटन', true),
      anchor('series.checkoutModal', 'Purchase confirmation dialog', 'खरीद पुष्टि', true),
      anchor('series.reviews', 'Student reviews', 'छात्र समीक्षाएँ'),
      anchor('series.reviewForm', 'Write a review form', 'समीक्षा लिखें', true),
    ],
  },
  {
    routePattern: '/arena',
    pageKey: 'arena',
    aiGuideKey: 'arena',
    theme: 'dark',
    mode: 'contextual_full',
    titleEn: 'Compete Arena',
    titleHi: 'प्रतियोगिता अखाड़ा',
    subTabs: ['tournaments', 'duels', 'coin', 'leagues'],
    anchors: [
      anchor('arena.overview', 'Compete header', 'प्रतियोगिता शीर्षक'),
      anchor('arena.tabs', 'Tournaments, 1v1, Coin Battles & Leagues tabs', 'प्रतियोगिता टैब', true),
      anchor('arena.groups', 'Live, Upcoming & Past filter chips', 'स्थिति फ़िल्टर', true, 'tournaments'),
      anchor('arena.filters', 'Exam & entry fee filters', 'परीक्षा और शुल्क फ़िल्टर', true, 'tournaments'),
      anchor('arena.list', 'Contest list', 'प्रतियोगिता सूची', true, 'tournaments'),
      anchor('arena.clearFilters', 'Reset contest filters', 'फ़िल्टर साफ़ करें', true, 'tournaments'),
      anchor('duel.rating', '1v1 Elo rating card', '1v1 रेटिंग', true, 'duels'),
      anchor('duel.exams', 'Select duel exam', 'मुकाबला परीक्षा चुनें', true, 'duels'),
      anchor('duel.find', 'Find 1v1 match', '1v1 मैच खोजें', true, 'duels'),
      anchor('duel.challenge', 'Challenge a friend', 'दोस्त को चुनौती दें', true, 'duels'),
      anchor('duel.join', 'Join invite code', 'कोड से जुड़ें', true, 'duels'),
      anchor('duel.recent', 'Recent 1v1 duels', 'हाल के मुकाबले', true, 'duels'),
      anchor('coin.balance', 'Coin battle wallet summary', 'कॉइन बैटल बैलेंस', true, 'coin'),
      anchor('coin.walletLink', 'Open wallet from Coin Battles', 'वॉलेट खोलें', true, 'coin'),
      anchor('coin.offers', 'Available Coin Battle tiers', 'कॉइन बैटल विकल्प', true, 'coin'),
      anchor('coin.offerCard', 'Coin Battle tier card', 'कॉइन बैटल कार्ड', true, 'coin'),
      anchor('coin.joinOffer', 'Join or resume Coin Battle', 'कॉइन मुकाबला खेलें', true, 'coin'),
      anchor('coin.shortfallTopup', 'Top up needed Coins button', 'कॉइन जोड़ें बटन', true, 'coin'),
      anchor('league.tiers', 'League tiers summary', 'लीग स्तर', true, 'leagues'),
      anchor('league.leaderboard', 'League standings table', 'लीग रैंकिंग सूची', true, 'leagues'),
    ],
  },
  {
    routePattern: '/tournament/:slug',
    pageKey: 'contest_detail',
    aiGuideKey: 'arena',
    theme: 'dark',
    mode: 'contextual_full',
    titleEn: 'Contest Details',
    titleHi: 'प्रतियोगिता विवरण',
    anchors: [
      anchor('contest.hero', 'Contest banner & countdown', 'प्रतियोगिता मुख्य कार्ड'),
      anchor('contest.back', 'Back to Compete', 'वापस जाएँ', true),
      anchor('contest.share', 'Share contest link', 'प्रतियोगिता साझा करें', true),
      anchor('contest.trust', 'Proctoring & fair play trust note', 'निष्पक्ष नियम सूचना', true),
      anchor('contest.schedule', 'Schedule & registration window', 'समय-सारणी और अंतिम तिथि', true),
      anchor('contest.eligibility', 'Eligibility & proctoring requirements', 'पात्रता व नियम', true),
      anchor('contest.prizes', 'Prize distribution table', 'इनाम तालिका'),
      anchor('contest.feeBreakdown', 'Entry fee & Coin breakdown', 'प्रवेश शुल्क विवरण', true),
      anchor('contest.rules', 'Scoring & rules', 'अंक और नियम', true),
      anchor('contest.refundPolicy', 'Refund policy details', 'रिफंड नियम', true),
      anchor('contest.action', 'Register or enter contest button', 'पंजीकरण / प्रवेश बटन'),
    ],
  },
  {
    routePattern: '/tournament/:slug/results',
    pageKey: 'contest_results',
    aiGuideKey: 'arena',
    theme: 'dark',
    mode: 'contextual_full',
    titleEn: 'Contest Rankings & Results',
    titleHi: 'प्रतियोगिता रैंकिंग व परिणाम',
    anchors: [
      anchor('ranking.overview', 'Results header', 'परिणाम शीर्षक'),
      anchor('ranking.summary', 'Your rank & prize status', 'आपकी रैंक और इनाम स्थिति', true),
      anchor('ranking.verify', 'Verify contest results link', 'परिणाम सत्यापित करें', true),
      anchor('ranking.leaderboard', 'Final leaderboard', 'अंतिम लीडरबोर्ड', true),
    ],
  },
  {
    routePattern: '/duels',
    pageKey: 'duels_redirect',
    theme: 'dark',
    mode: 'blocked',
    titleEn: 'Duels Redirect',
    titleHi: 'मुकाबले',
    anchors: [],
  },
  {
    routePattern: '/duels/challenge/:id',
    pageKey: 'duel_challenge_redirect',
    theme: 'dark',
    mode: 'blocked',
    titleEn: 'Duel Challenge Redirect',
    titleHi: 'चुनौती',
    anchors: [],
  },
  {
    routePattern: '/duels/play',
    pageKey: 'duels_play',
    theme: 'dark',
    mode: 'quiet_help_only',
    titleEn: '1v1 Live Match',
    titleHi: '1v1 लाइव मुकाबला',
    anchors: [
      anchor('duel.waiting', 'Matchmaking queue status', 'प्रतिद्वंद्वी खोज स्थिति', true),
      anchor('duel.intro.title', 'Match intro header', 'मैच परिचय', true),
      anchor('duel.intro.vs', 'Opponent card', 'प्रतिद्वंद्वी विवरण', true),
      anchor('duel.intro.timer', 'Match start countdown', 'मैच काउंटडाउन', true),
      anchor('duel.finished.back', 'Back from match summary', 'वापस बटन', true),
      anchor('duel.finished.title', 'Match outcome', 'मैच परिणाम', true),
      anchor('duel.finished.vsRow', 'Score comparison row', 'स्कोर तुलना', true),
      anchor('duel.finished.rating', 'Rating & coins update', 'रेटिंग और कॉइन', true),
      anchor('duel.finished.coins', 'Coins settled summary', 'कॉइन परिणाम', true),
      anchor('duel.finished.rematchOffer', 'Rematch invitation card', 'पुनः मुकाबला प्रस्ताव', true),
      anchor('duel.finished.rematch', 'Play rematch button', 'फिर से खेलें बटन', true),
      anchor('duel.finished.backToArena', 'Return to Compete', 'अखाड़े में वापस जाएँ', true),
    ],
  },
  {
    routePattern: '/tests',
    pageKey: 'tests',
    aiGuideKey: 'practice',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'My Tests',
    titleHi: 'मेरे टेस्ट',
    subTabs: ['tournaments', 'series', 'history'],
    anchors: [
      anchor('tests.overview', 'My Tests header', 'मेरे टेस्ट शीर्षक'),
      anchor('tests.tabs', 'Contests, Series & Past Attempts tabs', 'टैब चुनें'),
      anchor('tests.tab.tournaments', 'Registered contests tab', 'प्रतियोगिता टैब'),
      anchor('tests.tab.series', 'Unlocked series tab', 'सीरीज़ टैब'),
      anchor('tests.tab.history', 'Past attempts tab', 'पिछले टेस्ट टैब'),
      anchor('tests.list', 'Tests & attempts list', 'टेस्ट और परिणाम सूची'),
      anchor('tests.retry', 'Reload my tests button', 'पुनः प्रयास बटन', true),
    ],
  },
  {
    routePattern: '/exam/check',
    pageKey: 'exam_check',
    theme: 'light',
    mode: 'blocked',
    titleEn: 'Exam Readiness Check',
    titleHi: 'परीक्षा जाँच',
    anchors: [],
  },
  {
    routePattern: '/exam/:attemptId',
    pageKey: 'exam_attempt',
    theme: 'light',
    mode: 'blocked',
    titleEn: 'Live Exam',
    titleHi: 'लाइव परीक्षा',
    anchors: [],
  },
  {
    routePattern: '/result/:attemptId',
    pageKey: 'result_detail',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Attempt Result',
    titleHi: 'टेस्ट परिणाम',
    anchors: [
      anchor('results.title', 'Result header', 'परिणाम शीर्षक'),
      anchor('results.notice', 'Submission notice', 'जमा स्थिति सूचना', true),
      anchor('results.score', 'Score & accuracy card', 'स्कोर और सटीकता'),
      anchor('results.stats', 'Accuracy & time summary', 'सटीकता व समय'),
      anchor('results.sections', 'Section breakdown', 'सेक्शन विश्लेषण', true),
      anchor('results.leaderboard', 'Contest rank link', 'प्रतियोगिता रैंक', true),
      anchor('results.review', 'Answer review list', 'उत्तर समीक्षा'),
      anchor('results.reviewItems', 'Question explanations', 'प्रश्न समाधान', true),
      anchor('results.lockedKey', 'Locked answer key notice', 'उत्तर कुंजी सूचना', true),
      anchor('results.done', 'Finish review button', 'पूर्ण बटन'),
    ],
  },
  {
    routePattern: '/analysis',
    pageKey: 'analysis',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Performance Analysis',
    titleHi: 'प्रदर्शन विश्लेषण',
    anchors: [
      anchor('analysis.overview', 'Analysis header', 'विश्लेषण शीर्षक'),
      anchor('analysis.summary', 'Overall test summary', 'समग्र सारांश'),
      anchor('analysis.subjects', 'Subject accuracy breakdown', 'विषयवार सटीकता', true),
      anchor('analysis.trend', 'Score trend chart', 'स्कोर प्रगति', true),
      anchor('analysis.mistakesCta', 'Fix Mistakes shortcut', 'गलतियाँ सुधारें', true),
    ],
  },
  {
    routePattern: '/mistakes',
    pageKey: 'mistakes',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Fix Mistakes',
    titleHi: 'गलतियाँ सुधारें',
    anchors: [
      anchor('mistakes.overview', 'Fix Mistakes header', 'गलतियाँ सुधारें शीर्षक'),
      anchor('mistakes.list', 'Missed questions & solutions', 'गलत प्रश्न और समाधान'),
    ],
  },
  {
    routePattern: '/wallet',
    pageKey: 'wallet',
    aiGuideKey: 'wallet',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Coin Wallet',
    titleHi: 'कॉइन वॉलेट',
    anchors: [
      anchor('wallet.overview', 'Wallet header', 'वॉलेट शीर्षक'),
      anchor('wallet.balance', 'Purchased & Earned balances', 'खरीदे और अर्जित कॉइन'),
      anchor('wallet.actions', 'Top up, Rewards & Coin Guide links', 'वॉलेट विकल्प'),
      anchor('wallet.guideLink', 'Coin & Safety Guide row', 'कॉइन सुरक्षा गाइड', true),
      anchor('wallet.goal', 'Next reward progress', 'अगला इनाम प्रगति', true),
      anchor('wallet.rewards', 'Daily check-in & streaks', 'दैनिक चेक-इन', true),
      anchor('wallet.earnWays', 'Ways to earn Coins list', 'कॉइन कमाने के तरीके', true),
      anchor('wallet.referral', 'Refer & Earn summary', 'रेफ़र और कमाएँ', true),
      anchor('wallet.transactions', 'Coin transaction history', 'कॉइन लेन-देन इतिहास', true),
      anchor('wallet.loadMore', 'Load older transactions button', 'और लेन-देन लोड करें', true),
    ],
  },
  {
    routePattern: '/wallet/guide',
    pageKey: 'wallet_guide',
    aiGuideKey: 'wallet',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Coin & Safety Guide',
    titleHi: 'कॉइन व सुरक्षा गाइड',
    anchors: [
      anchor('coins.title', 'Coin Guide header', 'कॉइन गाइड शीर्षक'),
      anchor('coins.step.1', 'Purchased vs Earned Coins rule', 'खरीदे बनाम अर्जित कॉइन'),
      anchor('coins.step.2', 'Top-up rule', 'टॉप-अप नियम', true),
      anchor('coins.step.3', 'Contests & Battles usage', 'प्रतियोगिता उपयोग', true),
      anchor('coins.step.4', 'Redemptions & payouts rule', 'इनाम व निकासी', true),
      anchor('coins.step.actions', 'Quick guide action button', 'गाइड शॉर्टकट', true),
      anchor('coins.earnWays', 'Ways to earn Coins', 'कॉइन कमाने के तरीके'),
      anchor('coins.safety', 'Wallet safety & verification', 'वॉलेट सुरक्षा नियम'),
    ],
  },
  {
    routePattern: '/wallet/topup',
    pageKey: 'wallet_topup',
    aiGuideKey: 'wallet',
    theme: 'light',
    mode: 'quiet_help_only',
    titleEn: 'Add Coins',
    titleHi: 'कॉइन जोड़ें',
    anchors: [
      anchor('wallet.topup.title', 'Add Coins header', 'कॉइन जोड़ें शीर्षक'),
      anchor('wallet.topup.overview', 'Top-up help bar', 'टॉप-अप सहायता'),
      anchor('wallet.topup.balance', 'Current coin balance', 'वर्तमान बैलेंस', true),
      anchor('wallet.topup.dobCta', 'Date of birth verification prompt', 'आयु सत्यापन', true),
      anchor('wallet.topup.packs', 'Coin pack grid', 'कॉइन पैक विकल्प', true),
      anchor('wallet.topup.note', 'Usage & eligibility note', 'उपयोग व पात्रता सूचना', true),
      anchor('wallet.topup.pay', 'Proceed to payment', 'भुगतान करें', true),
    ],
  },
  {
    routePattern: '/wallet/rewards',
    pageKey: 'wallet_rewards',
    aiGuideKey: 'wallet',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Rewards Store',
    titleHi: 'इनाम स्टोर',
    anchors: [
      anchor('rewards.overview', 'Rewards Store header', 'इनाम स्टोर शीर्षक'),
      anchor('rewards.balance', 'Redeemable Earned Coins', 'रिडीम योग्य अर्जित कॉइन'),
      anchor('rewards.filters', 'Category filter chips', 'श्रेणी फ़िल्टर', true),
      anchor('rewards.list', 'Available rewards catalog', 'इनाम सूची', true),
      anchor('rewards.retry', 'Reload rewards button', 'पुनः प्रयास बटन', true),
      anchor('rewards.empty', 'Empty state notice', 'खाली स्थिति सूचना', true),
    ],
  },
  {
    routePattern: '/wallet/reward/:id',
    pageKey: 'wallet_reward_detail',
    aiGuideKey: 'wallet',
    theme: 'light',
    mode: 'quiet_help_only',
    titleEn: 'Reward Details',
    titleHi: 'इनाम विवरण',
    anchors: [
      anchor('reward.overview', 'Reward header', 'इनाम शीर्षक'),
      anchor('reward.details', 'Eligibility & coin requirements', 'पात्रता व कॉइन आवश्यकता', true),
      anchor('reward.redeem', 'Redeem reward form', 'इनाम रिडीम फॉर्म', true),
      anchor('reward.dobCta', 'Add date of birth link', 'जन्मतिथि जोड़ें', true),
      anchor('reward.submit', 'Confirm redemption button', 'रिडीम पुष्टि बटन', true),
    ],
  },
  {
    routePattern: '/wallet/redemptions',
    pageKey: 'wallet_redemptions',
    aiGuideKey: 'wallet',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'My Redemptions',
    titleHi: 'मेरे इनाम व निकासी',
    anchors: [
      anchor('redemptions.overview', 'Redemptions header', 'इनाम स्थिति शीर्षक'),
      anchor('redemptions.list', 'Redemption requests & status', 'इनाम अनुरोध व स्थिति'),
      anchor('redemptions.copyCode', 'Copy voucher code button', 'कोड कॉपी बटन', true),
      anchor('redemptions.cancel', 'Cancel pending redemption', 'अनुरोध रद्द बटन', true),
    ],
  },
  {
    routePattern: '/wallet/referral',
    pageKey: 'wallet_referral',
    aiGuideKey: 'wallet',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Refer & Earn',
    titleHi: 'रेफ़र और कमाएँ',
    anchors: [
      anchor('referral.title', 'Refer & Earn header', 'रेफ़र शीर्षक', true),
      anchor('referral.overview', 'Share referral code & link', 'कोड व लिंक साझा करें', true),
      anchor('referral.copy', 'Copy invite code button', 'कोड कॉपी बटन', true),
      anchor('referral.share', 'Share invite link button', 'लिंक साझा बटन', true),
      anchor('referral.earnings', 'Referral summary stats', 'रेफ़रल कमाई सारांश', true),
      anchor('referral.tiers', 'Tier A/B/C commission rules', 'टियर कमीशन नियम', true),
      anchor('referral.tierA', 'Tier A commission rule', 'टियर A नियम', true),
      anchor('referral.tierB', 'Tier B commission rule', 'टियर B नियम', true),
      anchor('referral.tierC', 'Tier C commission rule', 'टियर C नियम', true),
      anchor('referral.claim', 'Claim friend’s invite code', 'इनवाइट कोड दर्ज करें', true),
      anchor('referral.claimForm', 'Enter & apply invite code form', 'कोड लागू करें फॉर्म', true),
      anchor('referral.howItWorks', 'Qualifying rules & steps', 'पात्रता व प्रक्रिया', true),
      anchor('referral.commissions', 'Recent commissions history', 'कमीशन इतिहास', true),
      anchor('referral.disabled', 'Program unavailable notice', 'कार्यक्रम बंद सूचना', true),
    ],
  },
  {
    routePattern: '/orders',
    pageKey: 'orders',
    aiGuideKey: 'wallet',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Orders & Receipts',
    titleHi: 'ऑर्डर और रसीदें',
    anchors: [
      anchor('orders.overview', 'Orders header', 'ऑर्डर शीर्षक'),
      anchor('orders.list', 'Order history list', 'ऑर्डर सूची'),
    ],
  },
  {
    routePattern: '/orders/:id',
    pageKey: 'order_detail',
    aiGuideKey: 'wallet',
    theme: 'light',
    mode: 'quiet_help_only',
    titleEn: 'Order Receipt',
    titleHi: 'ऑर्डर रसीद',
    anchors: [
      anchor('order.overview', 'Order receipt header', 'रसीद शीर्षक'),
      anchor('order.status', 'Payment status & breakdown', 'भुगतान स्थिति व विवरण', true),
      anchor('order.actions', 'Order help & retry options', 'सहायता व पुनः प्रयास', true),
    ],
  },
  {
    routePattern: '/profile',
    pageKey: 'profile',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Profile',
    titleHi: 'प्रोफ़ाइल',
    anchors: [
      anchor('profile.hero', 'Profile card & exam badges', 'प्रोफ़ाइल कार्ड', true),
      anchor('profile.overview', 'Stats & streak summary', 'प्रोफ़ाइल सारांश'),
      anchor('profile.exams', 'Target exam tags', 'लक्षित परीक्षाएँ', true),
      anchor('profile.analytics', 'Progress & Analysis link', 'प्रगति व विश्लेषण'),
      anchor('profile.wallet', 'Coin Wallet shortcut', 'कॉइन वॉलेट', true),
      anchor('profile.referral', 'Refer & Earn shortcut', 'रेफ़र और कमाएँ', true),
      anchor('profile.orders', 'Orders & receipts link', 'ऑर्डर और रसीदें'),
      anchor('profile.language', 'Language switcher (EN/HI)', 'भाषा बदलें'),
      anchor('profile.notifications', 'Notification preferences link', 'सूचना सेटिंग्स'),
      anchor('profile.settings', 'Account settings link', 'खाता सेटिंग्स'),
      anchor('profile.privacy', 'Privacy & data export link', 'गोपनीयता व डेटा'),
      anchor('profile.help', 'Help & support link', 'मदद और सहायता'),
      anchor('profile.logout', 'Sign out button', 'लॉग आउट बटन'),
    ],
  },
  {
    routePattern: '/support',
    pageKey: 'support',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Help & Support',
    titleHi: 'मदद और सहायता',
    anchors: [
      anchor('support.overview', 'Support header', 'सहायता शीर्षक'),
      anchor('support.contact', 'Support contact email card', 'संपर्क ईमेल', true),
      anchor('support.newTicket', 'Create new support ticket', 'नया टिकट बनाएँ'),
      anchor('support.tickets', 'Your support tickets', 'आपके टिकट', true),
      anchor('support.faqs', 'Frequently asked questions', 'अक्सर पूछे जाने वाले प्रश्न'),
    ],
  },
  {
    routePattern: '/support/new',
    pageKey: 'support_new',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'New Support Request',
    titleHi: 'नया सहायता अनुरोध',
    anchors: [
      anchor('support-new.overview', 'New ticket header', 'नया अनुरोध शीर्षक'),
      anchor('support-new.form', 'Ticket category & description form', 'सहायता फ़ॉर्म'),
    ],
  },
  {
    routePattern: '/support/:id',
    pageKey: 'support_ticket',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Support Ticket',
    titleHi: 'सहायता टिकट',
    anchors: [
      anchor('support-ticket.overview', 'Ticket header', 'टिकट शीर्षक'),
      anchor('support-ticket.thread', 'Conversation messages', 'वार्तालाप'),
      anchor('support-ticket.reply', 'Send reply box', 'जवाब भेजें', true),
    ],
  },
  {
    routePattern: '/notifications',
    pageKey: 'notifications',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Notifications',
    titleHi: 'सूचनाएँ',
    anchors: [
      anchor('notifications.overview', 'Notifications header', 'सूचना शीर्षक'),
      anchor('notifications.settingsBtn', 'Open notification settings', 'सूचना सेटिंग्स बटन', true),
      anchor('notifications.filters', 'Category filter chips', 'श्रेणी फ़िल्टर', true),
      anchor('notifications.list', 'Notification alerts list', 'सूचना सूची'),
    ],
  },
  {
    routePattern: '/notification-settings',
    pageKey: 'notification_settings',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Notification Settings',
    titleHi: 'सूचना सेटिंग्स',
    anchors: [
      anchor('notification-settings.overview', 'Settings header', 'सूचना सेटिंग्स शीर्षक'),
      anchor('notification-settings.systemPermission', 'Device push permission status', 'पुश अनुमति स्थिति', true),
      anchor('notification-settings.toggles', 'Alert category switches', 'अलर्ट नियंत्रण'),
    ],
  },
  {
    routePattern: '/settings',
    pageKey: 'settings',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Settings & Companion Privacy',
    titleHi: 'सेटिंग्स और साथी गोपनीयता',
    anchors: [
      anchor('settings.overview', 'Settings header', 'सेटिंग्स शीर्षक'),
      anchor('settings.preferences', 'Language & daily study goal', 'भाषा व दैनिक लक्ष्य'),
      anchor('settings.saveButton', 'Save preferences button', 'सेटिंग्स सहेजें बटन'),
      anchor('settings.language', 'App language preference', 'ऐप भाषा विकल्प'),
      anchor('settings.companionPrivacy', 'Companion quiet & privacy toggles', 'साथी गोपनीयता व सहमति'),
    ],
  },
  {
    routePattern: '/privacy',
    pageKey: 'privacy',
    theme: 'light',
    mode: 'contextual_full',
    titleEn: 'Privacy & Your Data',
    titleHi: 'गोपनीयता व आपका डेटा',
    anchors: [
      anchor('privacy.overview', 'Privacy header', 'गोपनीयता शीर्षक'),
      anchor('privacy.controls', 'Export data or delete account', 'डेटा डाउनलोड व खाता हटाएँ'),
    ],
  },
];

export function normalizePetRoute(raw: string): string {
  const clean = (raw || '/').split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  return clean;
}

export function matchPetRoutePattern(pattern: string, path: string): boolean {
  const normPattern = normalizePetRoute(pattern);
  const normPath = normalizePetRoute(path);
  if (normPattern === normPath) return true;
  const a = normPattern.split('/').filter(Boolean);
  const b = normPath.split('/').filter(Boolean);
  return a.length === b.length && a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
}

export function resolvePetPageEntry(rawRoute: string): PetPageRegistryEntry | null {
  const norm = normalizePetRoute(rawRoute);
  const exact = PET_PAGE_REGISTRY.find((p) => normalizePetRoute(p.routePattern) === norm);
  if (exact) return exact;
  return PET_PAGE_REGISTRY.find((p) => matchPetRoutePattern(p.routePattern, norm)) ?? null;
}

export function petRouteMode(rawRoute: string): PetRouteMode {
  return resolvePetPageEntry(rawRoute)?.mode ?? 'contextual_full';
}

export function petRouteTheme(rawRoute: string): PetRouteTheme {
  return resolvePetPageEntry(rawRoute)?.theme ?? 'light';
}

export function isPetDarkRoute(rawRoute: string): boolean {
  return petRouteTheme(rawRoute) === 'dark';
}

export function petPageKeyFromRoute(rawRoute: string): string {
  return resolvePetPageEntry(rawRoute)?.pageKey ?? 'unknown';
}

export const PET_ANCHOR_PREFIXES = [
  'home.tournament_',
  'home.exam_',
  'home.mission_',
  'store.collection.',
  'store.section.',
  'series.test.',
  'wallet.topup.pack.',
  'rewards.card.',
  'duel.question.option.',
  'coins.step.',
] as const;

export const PET_ANCHOR_CATALOG: readonly string[] = Array.from(
  new Set(PET_PAGE_REGISTRY.flatMap((page) => page.anchors.map((a) => a.id))),
);

export function isKnownPetAnchor(id: string): boolean {
  if (!id) return false;
  if (PET_ANCHOR_CATALOG.includes(id)) return true;
  return PET_ANCHOR_PREFIXES.some((prefix) => id.startsWith(prefix));
}

export const PET_ANCHOR_GROUPS = PET_PAGE_REGISTRY.filter((p) => p.anchors.length > 0).map((p) => ({
  route: p.routePattern,
  titleEn: p.titleEn,
  anchors: p.anchors,
}));
