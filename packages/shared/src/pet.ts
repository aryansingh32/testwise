import { z } from 'zod';
export * from './pet-registry';

export const PET_ANIMATIONS = [
  'Greetings',
  'Idle_and_Blinking',
  'Jump_and_Landing',
  'Pointing_Left',
  'Pointing_Right',
  'Walking',
  'Corner_Peeking',
  'Corner_Hiding',
  'Celebration',
  'Thinking',
] as const;

export const PET_PEEK_ZONES = ['upper-right', 'middle-right', 'lower-right', 'middle-left', 'upper-left'] as const;
export type PetPeekZone = (typeof PET_PEEK_ZONES)[number];

export const PET_FEATURE_FLAGS = [
  'none',
  'store',
  'tournaments',
  'duels',
  'leaderboards',
  'dailyMissions',
  'wallet',
  'redemptions',
  'referrals',
  'supportTickets',
] as const;
export type PetFeatureGate = (typeof PET_FEATURE_FLAGS)[number];

export const PET_AUDIENCE_SEGMENTS = [
  'newly_registered',
  'beginner_needs_guidance',
  'returning',
  'experienced',
  'active_free_learner',
  'unfinished_activity',
  'exam_specific',
  'premium_interested',
  'first_time_customer',
  'existing_customer',
  'topup_explorer',
  'referral_participant',
  'eligible_rewarded_ad',
  'pending_support',
  'event_interested',
  'inactive',
  'promotions_opted_out',
] as const;
export type PetSegmentId = (typeof PET_AUDIENCE_SEGMENTS)[number];

// Pet behavior profile (persisted locally, synced to server)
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
  // Extended fields for intelligence
  interactionCounts?: number[];
  recommendationShows?: number;
  recommendationFollows?: number;
  conversions?: number;
  actionCounts?: Record<string, number>;
  shares?: number;
  accuracyTrend?: number;
  ratingTrend?: number;
  avgSessionLengthMs?: number;
}

export const PET_ACTION_IDS = [
  'EXPLAIN_PAGE',
  'START_TUTORIAL',
  'HIGHLIGHT_ELEMENT',
  'SCROLL_TO_ANCHOR',
  'NAVIGATE_TO_ROUTE',
  'RESUME_LEARNING',
  'SHOW_PROGRESS',
  'RECOMMEND_PRACTICE',
  'SHOW_TEST_SERIES',
  'OPEN_COIN_DUELS',
  'OPEN_QUIZ_BATTLES',
  'OPEN_CONTESTS',
  'SHOW_TOPUP_OPTIONS',
  'EXPLAIN_COIN_BALANCE',
  'SHOW_COIN_SHORTFALL',
  'OPEN_WALLET',
  'SHOW_ACTIVE_OFFER',
  'RESUME_CHECKOUT',
  'SHOW_REFERRAL_PROGRAM',
  'COPY_REFERRAL_CODE',
  'SHARE_REFERRAL_LINK',
  'SHOW_REWARDED_AD',
  'SHOW_ACTIVE_EVENTS',
  'OPEN_EVENT_DETAILS',
  'OPEN_SUPPORT',
  'PREPARE_SUPPORT_REQUEST',
  'PAUSE_PET',
  'HIDE_PET',
  'SUPPRESS_PROMOTIONS',
] as const;
export type PetActionId = (typeof PET_ACTION_IDS)[number];

export const PET_MICRO_EVENT_IDS = [
  'app_opened',
  'page_first_visit',
  'unfinished_activity',
  'weak_topic_ready',
  'notification_arrived',
  'competition_approaching',
  'competition_urgent',
  'test_completed',
  'personal_best',
  'level_up',
  'daily_goal_completed',
  'achievement_unlocked',
  'scroll_discovery',
  'user_inactivity',
  'support_requested',
  'network_error',
  'referral_prompt',
  'topup_hint',
  'duel_invite',
  'idle_practice_nudge',
  'ad_promoted',
  'coin_stage_intro',
  'coin_shortfall_detected',
  'topup_pack_compared',
  'payment_failed',
  'checkout_resumed',
  'payment_succeeded',
  'referral_shared',
  'referral_code_copied',
  'campaign_impression',
  'campaign_clicked',
  'campaign_dismissed',
  'campaign_converted',
  'promotions_opted_out',
  'silence_chosen',
  'premium_series_viewed',
  'event_discovered',
  'daily_reward_hint',
  'rewarded_ad_shown',
  'rewarded_ad_completed',
  'tutorial_expired',
  // Home page specific events
  'hero_carousel_spotlight',
  'wallet_strip_guidance',
  'quick_actions_smart',
  'continue_learning_guidance',
  'tournament_rail_spotlight',
  'exam_grid_guidance',
  'daily_missions_guidance',
  'rewards_card_guidance',
  'next_goal_guidance',
  'referral_card_guidance',
  'smart_welcome',
  // Store page specific events & conversion psychology
  'store_carousel_spotlight',
  'store_events_spotlight',
  'store_recommended_nudge',
  'store_offers_savings',
  'store_within_balance',
  'store_recent_resume',
  'store_free_sample_hook',
  // Revenue optimization events
  'topup_conversion_nudge',
  'contest_entry_optimization',
  'duel_matchmaking_nudge',
  'series_purchase_recommendation',
  'referral_viral_prompt',
  'retention_reengagement',
  'streak_risk_alert',
  'skill_gap_guidance',
  'social_proof_showcase',
  'loss_aversion_trigger',
  'urgency_countdown',
  'personalized_pack_offer',
  'win_probability_boost',
  'content_gap_filler',
  'referral_milestone_reward',
  'revenue_optimization',
  'coin_duel_promoted',
  'quiz_battle_promoted',
  'contest_promoted',
  'referral_celebrated',
] as const;
export type PetMicroEventId = (typeof PET_MICRO_EVENT_IDS)[number];

// PetMicroEvent - used by mobile app for runtime events
export interface PetMicroEvent {
  id: string;
  ruleId: PetMicroEventId;
  priority: number;
  dedupeKey: string;
  createdAt: number;
  expiresAt: number;
  animation: 'Greetings' | 'Idle_and_Blinking' | 'Jump_and_Landing' | 'Pointing_Left' | 'Pointing_Right' | 'Walking' | 'Corner_Peeking' | 'Corner_Hiding' | 'Celebration' | 'Thinking';
  messageEn: string;
  messageHi: string;
  actionId?: PetActionId;
  actionLabelEn?: string;
  actionLabelHi?: string;
  actionRoute?: string;
  secondaryActionLabelEn?: string;
  secondaryActionLabelHi?: string;
  secondaryActionRoute?: string;
  scrollAnchorId?: string;
  dismissCategory?: string;
  trackClickEvent?: string;
  trackAdId?: string;
  campaignId?: string;
  copyText?: string;
  copyLabelEn?: string;
  copyLabelHi?: string;
  shareText?: string;
  peekZone?: PetPeekZone;
  targetBell?: boolean;
  allowDuringForm?: boolean;
  explicitUserIntent?: boolean;
}

const text = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((v) => !/[<>]/.test(v), 'Plain text only');

const optionalShortText = z
  .string()
  .trim()
  .max(160)
  .refine((v) => !/[<>]/.test(v), 'Plain text only')
  .default('');

export const PET_FUNNEL_GOALS = [
  'topup',
  'series_purchase',
  'coin_duel',
  'quiz_battle',
  'contest',
  'practice',
  'referral',
  'onboarding',
  'retention',
] as const;
export type PetFunnelGoal = (typeof PET_FUNNEL_GOALS)[number];

export const petTutorialSchema = z.object({
  id: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  route: z.string().regex(/^\/[a-zA-Z0-9/_:-]*$/),
  anchor: z.string().regex(/^[a-z0-9_.-]{0,80}$/),
  subTab: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(),
  continueRoute: z.string().regex(/^(\/[a-zA-Z0-9/_:-]*)?$/).optional(),
  continueTab: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(),
  continueAnchorId: z.string().regex(/^[a-z0-9_.-]{0,80}$/).optional(),
  funnel: z.enum(PET_FUNNEL_GOALS).optional(),
  en: text,
  hi: text,
  animation: z.enum(PET_ANIMATIONS),
  trigger: z.enum(['visit', 'manual']),
  completion: z.enum(['acknowledge', 'interact']),
  next: z.string().max(80),
  priority: z.number().int().min(0).max(10),
  minXp: z.number().int().min(0),
  audience: z.enum(['ALL', 'SCHOOL', 'EXAM']),
  enabled: z.boolean(),
  version: z.number().int().min(1).optional(),
  expiresAt: z.string().datetime().optional(),
});

export const petKnowledgeSchema = z.object({
  id: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  feature: z.string().regex(/^[a-z0-9_.-]{1,40}$/),
  routes: z.array(z.string().regex(/^\/[a-zA-Z0-9/_:-]*$/)).min(1).max(12),
  anchor: z.string().regex(/^[a-z0-9_.-]{0,80}$/).default(''),
  titleEn: text,
  titleHi: text,
  summaryEn: text,
  summaryHi: text,
  actionRoute: z.string().regex(/^(\/[a-zA-Z0-9/_:-]*)?$/).default(''),
  actionLabelEn: optionalShortText,
  actionLabelHi: optionalShortText,
  requiresFlag: z.enum(PET_FEATURE_FLAGS).default('none'),
  enabled: z.boolean().default(true),
});

export const petEventRuleSchema = z.object({
  id: z.enum(PET_MICRO_EVENT_IDS),
  enabled: z.boolean().default(true),
  priority: z.number().int().min(0).max(100).default(15),
  cooldownSeconds: z.number().int().min(0).max(86400).default(120),
  animation: z.enum(PET_ANIMATIONS).default('Idle_and_Blinking'),
  en: optionalShortText,
  hi: optionalShortText,
});

export const petCustomStringsSchema = z.object({
  welcomeEn: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('Hi {{name}}, ready for today’s practice?'),
  welcomeHi: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('नमस्ते {{name}}, क्या आज के अभ्यास के लिए तैयार हैं?'),
  scrollPromptEn: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('There is more below on this page: {{label}}.'),
  scrollPromptHi: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('इस पेज पर नीचे और जानकारी है: {{label}}।'),
  notificationEn: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('You have {{count}} unread notification(s): {{title}}'),
  notificationHi: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('आपके पास {{count}} नई सूचना है: {{title}}'),
  supportIntroEn: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('Need help with {{page}}? Check FAQs or send a support request.'),
  supportIntroHi: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('{{page}} में मदद चाहिए? अक्सर पूछे जाने वाले प्रश्न देखें या सहायता अनुरोध भेजें।'),
  celebrateXpEn: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('Nice work! You earned XP and reached {{xp}} XP.'),
  celebrateXpHi: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('शाबाश! आपने XP अर्जित की और कुल {{xp}} XP पर पहुँच गए।'),
  celebrateLevelEn: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('Level {{level}} unlocked! Keep building momentum.'),
  celebrateLevelHi: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('स्तर {{level}} अनलॉक हो गया! इसी तरह अभ्यास जारी रखें।'),
  celebrateGoalEn: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('Daily goal achieved! Today’s {{goal}} questions are done.'),
  celebrateGoalHi: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('दैनिक लक्ष्य पूरा हुआ! आज के {{goal}} प्रश्न पूरे हो गए।'),
  celebrateBestEn: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('Personal best! You scored {{percent}}% on your latest test.'),
  celebrateBestHi: z.string().trim().max(240).refine((v) => !/[<>]/.test(v), 'Plain text only').default('नया व्यक्तिगत सर्वश्रेष्ठ! ताज़ा टेस्ट में {{percent}}% अंक।'),
});

export type PetKnowledgeEntry = z.infer<typeof petKnowledgeSchema>;
export type PetEventRule = z.infer<typeof petEventRuleSchema>;
export type PetCustomStrings = z.infer<typeof petCustomStringsSchema>;

export const PET_DEFAULT_KNOWLEDGE: PetKnowledgeEntry[] = [
  {
    id: 'know.home',
    feature: 'home',
    routes: ['/home'],
    anchor: 'home.daily_progress',
    titleEn: 'Home & Daily Goal',
    titleHi: 'होम और दैनिक लक्ष्य',
    summaryEn: 'Your home dashboard tracks today’s answered questions, XP level, featured events, referrals and quick shortcuts. Tap the gold coin pill anytime to top up or check rewards.',
    summaryHi: 'होम पेज पर आज के हल किए गए प्रश्न, XP स्तर, विशेष इवेंट, रेफ़रल और त्वरित शॉर्टकट दिखते हैं। टॉप-अप या इनाम देखने के लिए ऊपर कॉइन पिल दबाएँ।',
    actionRoute: '/home',
    actionLabelEn: 'View Home',
    actionLabelHi: 'होम देखें',
    requiresFlag: 'none',
    enabled: true,
  },
  {
    id: 'know.coins',
    feature: 'coins',
    routes: ['/home', '/wallet/guide'],
    anchor: 'home.coins',
    titleEn: 'Coins — Earn, Compete & Redeem',
    titleHi: 'कॉइन — कमाएँ, मुकाबला करें और रिडीम करें',
    summaryEn: 'Purchased Coins let you enter eligible paid contests, Coin Battles, and test series after checking fees and rules. Earned Coins come from daily rewards, wins, and qualifying referrals — and only Earned Coins redeem for vouchers, prizes, or payouts.',
    summaryHi: 'खरीदे गए कॉइन से आप नियम व शुल्क देखकर पेड प्रतियोगिता, कॉइन मुकाबले और टेस्ट सीरीज़ में शामिल हो सकते हैं। अर्जित कॉइन दैनिक इनाम, जीत और रेफ़रल से मिलते हैं और केवल यही इनाम व निकासी के लिए रिडीम होते हैं।',
    actionRoute: '/wallet/guide',
    actionLabelEn: 'Coin Guide',
    actionLabelHi: 'कॉइन गाइड',
    requiresFlag: 'wallet',
    enabled: true,
  },
  {
    id: 'know.referral',
    feature: 'referral',
    routes: ['/home', '/wallet/referral', '/join'],
    anchor: 'home.referral',
    titleEn: 'Refer & Earn — Invite Terms',
    titleHi: 'रेफ़र करें — शर्तें और इनाम',
    summaryEn: 'Review active referral rates, qualifying milestones, and reward limits before sharing your invite code with friends.',
    summaryHi: 'दोस्तों को आमंत्रित करने से पहले रेफ़रल कार्यक्रम की लागू दरें, शर्तें और सीमाएँ देखें।',
    actionRoute: '/wallet/referral',
    actionLabelEn: 'Refer & Earn',
    actionLabelHi: 'रेफ़र करें',
    requiresFlag: 'none',
    enabled: true,
  },
  {
    id: 'know.ads',
    feature: 'ads',
    routes: ['/home'],
    anchor: 'home.banners',
    titleEn: 'Featured Contests & Campaigns',
    titleHi: 'विशेष प्रतियोगिताएँ और अभियान',
    summaryEn: 'Inspect active event announcements and banners for schedule dates, eligibility criteria, entry fees, and open seats.',
    summaryHi: 'आने वाले ओलंपियाड, छात्रवृत्ति टेस्ट और प्रतियोगिताओं की तिथि, पात्रता, शुल्क व सीट विवरण देखें।',
    actionRoute: '/arena',
    actionLabelEn: 'Browse Contests',
    actionLabelHi: 'प्रतियोगिता देखें',
    requiresFlag: 'tournaments',
    enabled: true,
  },
  {
    id: 'know.practice',
    feature: 'practice',
    routes: ['/store', '/series/:slug', '/home'],
    anchor: 'store.overview',
    titleEn: 'Practice & Test Series',
    titleHi: 'अभ्यास और टेस्ट सीरीज़',
    summaryEn: 'Browse test series tailored to your exam, try free preview papers first, and check included mock counts, prices, and validity.',
    summaryHi: 'अपनी परीक्षा के अनुसार टेस्ट सीरीज़ चुनें, पहले मुफ़्त झलक पेपर आज़माएँ, और मॉक टेस्ट संख्या, मूल्य व वैधता देखें।',
    actionRoute: '/store',
    actionLabelEn: 'Open Practice',
    actionLabelHi: 'अभ्यास खोलें',
    requiresFlag: 'store',
    enabled: true,
  },
  {
    id: 'know.tournaments',
    feature: 'tournaments',
    routes: ['/arena', '/tournament/:slug', '/tournament/:slug/results', '/home'],
    anchor: 'arena.overview',
    titleEn: 'Tournaments & Test Wars',
    titleHi: 'टूर्नामेंट और टेस्ट वार',
    summaryEn: 'Compete in Mass, Knockout, League and Duel tournaments. Every event lists exact seats, negative marking rules, schedule, eligibility and prize tiers before you join.',
    summaryHi: 'मास, नॉकआउट, लीग और ड्यूल टूर्नामेंट में भाग लें। जुड़ने से पहले हर प्रतियोगिता में सीटें, अंक नियम, समय, पात्रता और इनाम तालिका साफ़ दिखती है।',
    actionRoute: '/arena',
    actionLabelEn: 'Go to Compete',
    actionLabelHi: 'प्रतियोगिता खोलें',
    requiresFlag: 'tournaments',
    enabled: true,
  },
  {
    id: 'know.duels',
    feature: 'duels',
    routes: ['/arena', '/duels/play', '/home'],
    anchor: 'arena.tabs',
    titleEn: '1v1 Battles & Coin Duels',
    titleHi: '1v1 और कॉइन मुकाबले',
    summaryEn: 'Play free Elo-rated 1v1 Battles, challenge a friend by invite code, or review eligibility and entry fee rules for optional Coin Battles.',
    summaryHi: 'मुफ़्त 1v1 ईएलओ मुकाबले खेलें, कोड से दोस्त को चुनौती दें, या वैकल्पिक कॉइन मुकाबलों की पात्रता व शुल्क नियम देखें।',
    actionRoute: '/arena',
    actionLabelEn: 'Play Battles',
    actionLabelHi: 'मुकाबले खेलें',
    requiresFlag: 'duels',
    enabled: true,
  },
  {
    id: 'know.mistakes',
    feature: 'mistakes',
    routes: ['/mistakes', '/analysis', '/result/:attemptId', '/home'],
    anchor: 'analysis.subjects',
    titleEn: 'Mistake Review & Analysis',
    titleHi: 'गलतियों की समीक्षा और विश्लेषण',
    summaryEn: 'Inspect every missed question with full explanations in Fix Mistakes and see topic-by-topic accuracy in Performance Analysis.',
    summaryHi: 'गलतियों की समीक्षा में हर गलत प्रश्न का समाधान पढ़ें और विश्लेषण में विषयवार सटीकता सुधारें।',
    actionRoute: '/mistakes',
    actionLabelEn: 'Fix mistakes',
    actionLabelHi: 'गलतियाँ सुधारें',
    requiresFlag: 'none',
    enabled: true,
  },
  {
    id: 'know.tests',
    feature: 'tests',
    routes: ['/tests', '/result/:attemptId'],
    anchor: 'tests.tabs',
    titleEn: 'My Tests & Score History',
    titleHi: 'मेरे टेस्ट और स्कोर इतिहास',
    summaryEn: 'Switch between your registered contests, unlocked series and past results to track rank, accuracy and solutions.',
    summaryHi: 'पंजीकृत टूर्नामेंट, अनलॉक की गई सीरीज़ और पुराने परिणामों के बीच आसानी से स्विच करें।',
    actionRoute: '/tests',
    actionLabelEn: 'Open My Tests',
    actionLabelHi: 'मेरे टेस्ट खोलें',
    requiresFlag: 'none',
    enabled: true,
  },
  {
    id: 'know.wallet',
    feature: 'wallet',
    routes: ['/wallet', '/wallet/guide', '/wallet/rewards', '/wallet/redemptions', '/wallet/referral', '/orders'],
    anchor: 'wallet.balance',
    titleEn: 'Wallet, Top-Up & Rewards',
    titleHi: 'वॉलेट, टॉप-अप और इनाम',
    summaryEn: 'See Purchased vs Earned coin balances separately, buy coin packs anytime for paid contests & series, or redeem Earned Coins in the Rewards store.',
    summaryHi: 'खरीदे और अर्जित कॉइन अलग देखें, पेड प्रतियोगिताओं के लिए कभी भी कॉइन पैक टॉप-अप करें या अर्जित कॉइन से इनाम चुनें।',
    actionRoute: '/wallet',
    actionLabelEn: 'Open Wallet',
    actionLabelHi: 'वॉलेट खोलें',
    requiresFlag: 'wallet',
    enabled: true,
  },
  {
    id: 'know.notifications',
    feature: 'notifications',
    routes: ['/notifications', '/notification-settings'],
    anchor: 'notifications.overview',
    titleEn: 'Notifications & Alerts',
    titleHi: 'सूचनाएँ और अलर्ट',
    summaryEn: 'Check live contest reminders, duel challenges and payout updates, or customize push categories.',
    summaryHi: 'प्रतियोगिता रिमाइंडर, मुकाबला चुनौतियाँ और भुगतान अपडेट यहाँ देखें या अलर्ट सेटिंग बदलें।',
    actionRoute: '/notifications',
    actionLabelEn: 'Open Notifications',
    actionLabelHi: 'सूचनाएँ देखें',
    requiresFlag: 'none',
    enabled: true,
  },
  {
    id: 'know.profile',
    feature: 'profile',
    routes: ['/profile', '/settings', '/privacy'],
    anchor: 'profile.overview',
    titleEn: 'Profile, Language & Preferences',
    titleHi: 'प्रोफ़ाइल, भाषा और सेटिंग्स',
    summaryEn: 'Track your streak and XP, jump to Wallet or Referrals, switch EN/HI language anytime and manage privacy or daily targets.',
    summaryHi: 'अपनी स्ट्रीक और XP देखें, वॉलेट व रेफ़रल खोलें, कभी भी अंग्रेज़ी/हिन्दी बदलें और गोपनीयता सेटिंग प्रबंधित करें।',
    actionRoute: '/profile',
    actionLabelEn: 'Open Profile',
    actionLabelHi: 'प्रोफ़ाइल खोलें',
    requiresFlag: 'none',
    enabled: true,
  },
  {
    id: 'know.support',
    feature: 'support',
    routes: ['/support', '/support/new', '/support/:id'],
    anchor: 'support.faqs',
    titleEn: 'Help & Support',
    titleHi: 'मदद और सहायता',
    summaryEn: 'Read FAQs about exams, duels, coins & payouts or raise a support ticket directly from anywhere in the app.',
    summaryHi: 'परीक्षा, मुकाबले, कॉइन और भुगतान से जुड़े प्रश्न पढ़ें या सीधे सहायता टिकट भेजें।',
    actionRoute: '/support',
    actionLabelEn: 'Open Support',
    actionLabelHi: 'सहायता खोलें',
    requiresFlag: 'none',
    enabled: true,
  },
];

export const PET_DEFAULT_EVENT_RULES: PetEventRule[] = [
  { id: 'app_opened', enabled: true, priority: 40, cooldownSeconds: 0, animation: 'Greetings', en: 'Hi {{name}}, good to see you back!', hi: 'नमस्ते {{name}}, फिर से स्वागत है!' },
  { id: 'page_first_visit', enabled: true, priority: 12, cooldownSeconds: 90, animation: 'Pointing_Left', en: '', hi: '' },
  { id: 'unfinished_activity', enabled: true, priority: 18, cooldownSeconds: 600, animation: 'Corner_Peeking', en: 'You have an unfinished test: {{title}}.', hi: 'आपका एक टेस्ट अधूरा है: {{title}}।' },
  { id: 'weak_topic_ready', enabled: true, priority: 14, cooldownSeconds: 900, animation: 'Thinking', en: '{{topic}} accuracy is {{percent}}%. Want to review mistakes?', hi: '{{topic}} में सटीकता {{percent}}% है। क्या गलतियाँ देखना चाहेंगे?' },
  { id: 'notification_arrived', enabled: true, priority: 24, cooldownSeconds: 45, animation: 'Idle_and_Blinking', en: 'New notification: {{title}}', hi: 'नई सूचना: {{title}}' },
  { id: 'competition_approaching', enabled: true, priority: 26, cooldownSeconds: 1800, animation: 'Corner_Peeking', en: '{{title}} starts soon. Check rules before entry.', hi: '{{title}} जल्द शुरू होने वाला है। शामिल होने से पहले नियम देखें।' },
  { id: 'competition_urgent', enabled: true, priority: 32, cooldownSeconds: 600, animation: 'Pointing_Left', en: '{{title}} starts in {{minutes}} min! Open and check rules now.', hi: '{{title}} {{minutes}} मिनट में शुरू! अभी नियम देखें।' },
  { id: 'test_completed', enabled: true, priority: 22, cooldownSeconds: 60, animation: 'Celebration', en: 'Test completed! Review solutions to lock in what you learned.', hi: 'टेस्ट पूरा हुआ! सीखी बातें पक्की करने के लिए समाधान देखें।' },
  { id: 'personal_best', enabled: true, priority: 28, cooldownSeconds: 120, animation: 'Celebration', en: 'Personal best! {{percent}}% on your latest attempt.', hi: 'नया सर्वश्रेष्ठ स्कोर! ताज़ा टेस्ट में {{percent}}%।' },
  { id: 'level_up', enabled: true, priority: 30, cooldownSeconds: 60, animation: 'Celebration', en: 'Level {{level}} reached! Great consistency.', hi: 'स्तर {{level}} पर पहुँच गए! बहुत बढ़िया निरंतरता।' },
  { id: 'daily_goal_completed', enabled: true, priority: 27, cooldownSeconds: 3600, animation: 'Celebration', en: 'Today’s study goal is complete!', hi: 'आज का अभ्यास लक्ष्य पूरा हो गया!' },
  { id: 'achievement_unlocked', enabled: true, priority: 25, cooldownSeconds: 120, animation: 'Celebration', en: 'Achievement unlocked: {{title}}', hi: 'नई उपलब्धि: {{title}}' },
  { id: 'scroll_discovery', enabled: true, priority: 8, cooldownSeconds: 180, animation: 'Pointing_Left', en: 'More below: {{label}}.', hi: 'नीचे और विकल्प हैं: {{label}}।' },
  { id: 'user_inactivity', enabled: true, priority: 4, cooldownSeconds: 90, animation: 'Corner_Peeking', en: '', hi: '' },
  { id: 'support_requested', enabled: true, priority: 20, cooldownSeconds: 0, animation: 'Thinking', en: 'Here are your support options.', hi: 'यहाँ सहायता विकल्प उपलब्ध हैं।' },
  { id: 'network_error', enabled: true, priority: 18, cooldownSeconds: 60, animation: 'Thinking', en: 'Connection looks slow right now. Your progress stays safe.', hi: 'नेटवर्क धीमा लग रहा है। आपकी प्रगति सुरक्षित है।' },
  { id: 'ad_promoted', enabled: true, priority: 19, cooldownSeconds: 900, animation: 'Pointing_Left', en: 'Featured announcement: {{title}}. Open to view full eligibility and dates.', hi: 'विशेष सूचना: {{title}}। पात्रता और तिथि देखने के लिए खोलें।' },
  { id: 'coin_stage_intro', enabled: true, priority: 15, cooldownSeconds: 300, animation: 'Thinking', en: '{{message}}', hi: '{{message}}' },
  { id: 'referral_prompt', enabled: true, priority: 15, cooldownSeconds: 43200, animation: 'Pointing_Left', en: 'Review referral terms before sharing invite code {{code}}.', hi: 'कोड {{code}} साझा करने से पहले रेफ़रल नियम देखें।' },
  { id: 'topup_hint', enabled: true, priority: 21, cooldownSeconds: 1800, animation: 'Pointing_Left', en: 'You need {{shortfall}} more Coins for {{title}}. Compare packs or earn more Coins if eligible.', hi: '{{title}} के लिए {{shortfall}} और कॉइन चाहिए। पैक देखें या पात्र तरीके से कॉइन कमाएँ।' },
  { id: 'duel_invite', enabled: true, priority: 17, cooldownSeconds: 1200, animation: 'Pointing_Right', en: 'Want to test your speed in an Elo-rated 1v1 practice match?', hi: 'क्या 1v1 ईएलओ अभ्यास मुकाबले में अपनी गति परखना चाहेंगे?' },
  { id: 'idle_practice_nudge', enabled: true, priority: 14, cooldownSeconds: 43200, animation: 'Corner_Peeking', en: 'A short practice paper helps reinforce weak topics steadily.', hi: 'एक छोटा अभ्यास टेस्ट कमज़ोर विषयों को मज़बूत करता है।' },
  { id: 'coin_shortfall_detected', enabled: true, priority: 34, cooldownSeconds: 15, animation: 'Thinking', en: 'You need {{shortfall}} more Coins for {{title}}.', hi: '{{title}} के लिए आपको {{shortfall}} और कॉइन चाहिए।' },
  { id: 'payment_failed', enabled: true, priority: 35, cooldownSeconds: 60, animation: 'Thinking', en: 'Your recent payment did not complete. View receipt details or contact support.', hi: 'आपका हालिया भुगतान पूरा नहीं हुआ। रसीद देखें या सहायता पाएँ।' },
  { id: 'checkout_resumed', enabled: true, priority: 26, cooldownSeconds: 600, animation: 'Pointing_Left', en: 'Your previous checkout order is still pending. Inspect its receipt or retry.', hi: 'आपका पिछला ऑर्डर अभी लंबित है। रसीद जाँचें या आगे बढ़ें।' },
  { id: 'payment_succeeded', enabled: true, priority: 33, cooldownSeconds: 30, animation: 'Celebration', en: 'Payment confirmed! Coins added to your wallet.', hi: 'भुगतान सफल रहा! कॉइन आपके वॉलेट में जुड़ गए हैं।' },
  { id: 'daily_reward_hint', enabled: true, priority: 20, cooldownSeconds: 21600, animation: 'Celebration', en: 'Your daily check-in reward ({{coins}} Coins) is ready to claim.', hi: 'आपका आज का दैनिक इनाम ({{coins}} कॉइन) लेने के लिए तैयार है।' },
  // Home page rules (synced with apps/mobile/src/pet/intelligence.ts)
  { id: 'hero_carousel_spotlight', enabled: true, priority: 22, cooldownSeconds: 600, animation: 'Pointing_Left', en: 'Featured announcement: "{{title}}". Open to review details.', hi: 'विशेष झलक: "{{title}}"। विवरण देखने के लिए खोलें।' },
  { id: 'wallet_strip_guidance', enabled: true, priority: 18, cooldownSeconds: 600, animation: 'Thinking', en: 'View your Purchased vs Earned Coin balances and Rewards shortcut here.', hi: 'यहाँ अपने खरीदे बनाम अर्जित कॉइन और इनाम विकल्प देखें।' },
  { id: 'quick_actions_smart', enabled: true, priority: 16, cooldownSeconds: 300, animation: 'Pointing_Left', en: 'Jump straight into your next relevant study action.', hi: 'अपने अगले उपयोगी अभ्यास विकल्प पर सीधे जाएँ।' },
  { id: 'continue_learning_guidance', enabled: true, priority: 20, cooldownSeconds: 600, animation: 'Pointing_Left', en: 'Pick up right where you left off in your enrolled test series.', hi: 'अपनी नामांकित टेस्ट सीरीज़ में जहाँ छोड़ा था वहीं से आगे बढ़ें।' },
  { id: 'tournament_rail_spotlight', enabled: true, priority: 24, cooldownSeconds: 900, animation: 'Pointing_Left', en: 'Open a tournament to review entry fees, dates, eligibility, and prize details.', hi: 'शुल्क, तिथि, पात्रता और इनाम नियम देखने के लिए प्रतियोगिता खोलें।' },
  { id: 'exam_grid_guidance', enabled: true, priority: 14, cooldownSeconds: 900, animation: 'Pointing_Left', en: 'Browse curated test series by exam category below.', hi: 'नीचे अपनी परीक्षा श्रेणी के अनुसार टेस्ट देखें।' },
  { id: 'daily_missions_guidance', enabled: true, priority: 15, cooldownSeconds: 600, animation: 'Thinking', en: 'Complete today’s missions to earn XP toward your daily streak.', hi: 'अपनी दैनिक स्ट्रीक व XP बढ़ाने के लिए आज के मिशन पूरे करें।' },
  { id: 'rewards_card_guidance', enabled: true, priority: 21, cooldownSeconds: 600, animation: 'Celebration', en: 'Daily check-in reward is ready to claim.', hi: 'आज का दैनिक चेक-इन इनाम लेने के लिए तैयार है।' },
  { id: 'next_goal_guidance', enabled: true, priority: 15, cooldownSeconds: 900, animation: 'Thinking', en: 'Track Earned Coins toward your next eligible reward target.', hi: 'अपने अगले पात्र इनाम के लिए अर्जित कॉइन प्रगति देखें।' },
  { id: 'referral_card_guidance', enabled: true, priority: 14, cooldownSeconds: 1800, animation: 'Pointing_Left', en: 'Review referral rules and share your code when eligible.', hi: 'रेफ़रल नियम देखें और पात्र होने पर कोड साझा करें।' },
  { id: 'smart_welcome', enabled: true, priority: 25, cooldownSeconds: 300, animation: 'Greetings', en: 'Welcome back, {{name}}! Ready for today’s goal?', hi: 'वापस स्वागत है, {{name}}! आज के लक्ष्य के लिए तैयार हैं?' },
  { id: 'store_carousel_spotlight', enabled: true, priority: 21, cooldownSeconds: 600, animation: 'Pointing_Left', en: 'Featured Store highlight: "{{title}}". Inspect included mocks before unlocking.', hi: 'स्टोर विशेष झलक: "{{title}}"। अनलॉक करने से पहले शामिल मॉक देखें।' },
  { id: 'store_events_spotlight', enabled: true, priority: 23, cooldownSeconds: 900, animation: 'Pointing_Left', en: 'Active discount event on selected test series — inspect pricing and end time.', hi: 'चयनित टेस्ट सीरीज़ पर सक्रिय छूट उपलब्ध है — मूल्य और समाप्ति समय देखें।' },
  { id: 'store_recommended_nudge', enabled: true, priority: 23, cooldownSeconds: 600, animation: 'Pointing_Left', en: 'Matched to your target exam — try a free sample test first if available.', hi: 'आपकी परीक्षा से मेल खाती सीरीज़ — उपलब्ध मुफ़्त सैंपल पहले आज़माएँ।' },
  { id: 'store_offers_savings', enabled: true, priority: 22, cooldownSeconds: 900, animation: 'Pointing_Left', en: 'Save more Coins on bundled mock series and active discount coupons.', hi: 'बंडल मॉक सीरीज़ और सक्रिय कूपन कोड से अपने कॉइन बचाएँ।' },
  { id: 'store_within_balance', enabled: true, priority: 24, cooldownSeconds: 600, animation: 'Celebration', en: 'You already have enough Coins to unlock curated practice packs today!', hi: 'आपके पास आज ही अभ्यास पैक अनलॉक करने के लिए पर्याप्त कॉइन हैं!' },
  { id: 'store_recent_resume', enabled: true, priority: 18, cooldownSeconds: 900, animation: 'Thinking', en: 'Still comparing recently viewed series? Check highlights and student reviews.', hi: 'हाल ही में देखी गई सीरीज़ की तुलना कर रहे हैं? विशेषताएँ और समीक्षाएँ देखें।' },
  { id: 'store_free_sample_hook', enabled: true, priority: 19, cooldownSeconds: 900, animation: 'Pointing_Left', en: 'Start with a zero-cost full practice mock or free sample inside paid series.', hi: 'निःशुल्क अभ्यास टेस्ट या मुफ़्त सैंपल पेपर से बिना किसी शुल्क शुरू करें।' },
  { id: 'revenue_optimization', enabled: true, priority: 23, cooldownSeconds: 900, animation: 'Pointing_Left', en: 'Unlock more practice and contests with your personalized offer.', hi: 'अपने लिए ख़ास ऑफ़र के साथ अधिक अभ्यास और प्रतियोगिताएँ अनलॉक करें।' },
];

export const petCampaignTypeSchema = z.enum([
  'topup_conversion',
  'first_purchase_nudge',
  'repeat_purchase',
  'referral_growth',
  'event_promotion',
  'premium_series',
  'banner_ad',
  'retention_comeback',
]);
export type PetCampaignType = z.infer<typeof petCampaignTypeSchema>;

export const petCampaignSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_.-]{1,80}$/),
  name: z.string().trim().min(1).max(120).refine((v) => !/[<>]/.test(v), 'Plain text only'),
  type: petCampaignTypeSchema,
  enabled: z.boolean().default(true),
  status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED']).default('ACTIVE'),
  priority: z.number().int().min(0).max(100).default(20),
  targetSegments: z.array(z.enum(PET_AUDIENCE_SEGMENTS)).max(17).default([]),
  routes: z.array(z.string().regex(/^\/[a-zA-Z0-9/_:*-]*$/)).max(12).default([]),
  titleEn: text,
  titleHi: text,
  bodyEn: text,
  bodyHi: text,
  ctaLabelEn: optionalShortText,
  ctaLabelHi: optionalShortText,
  actionId: z.enum(PET_ACTION_IDS).default('NAVIGATE_TO_ROUTE'),
  actionRoute: z.string().regex(/^(\/[a-zA-Z0-9/_:-]*)?$/).default(''),
  linkedPackId: z.string().max(80).default(''),
  linkedSeriesSlug: z.string().max(80).default(''),
  linkedTournamentSlug: z.string().max(80).default(''),
  linkedBannerId: z.string().max(80).default(''),
  couponCode: z.string().max(40).default(''),
  minBalanceCoins: z.number().int().min(0).nullable().default(null),
  maxBalanceCoins: z.number().int().min(0).nullable().default(null),
  startsAt: z.string().datetime().nullable().default(null),
  endsAt: z.string().datetime().nullable().default(null),
  cooldownSeconds: z.number().int().min(60).max(604800).default(3600),
  maxImpressionsPerDay: z.number().int().min(1).max(10).default(1),
  maxImpressionsPerSession: z.number().int().min(1).max(5).default(1),
  hideAfterDismissals: z.number().int().min(1).max(10).default(2),
  variantAWeight: z.number().int().min(0).max(100).default(100),
});
export type PetCampaign = z.infer<typeof petCampaignSchema>;

// ===== NEW INTELLIGENCE SYSTEM SCHEMAS =====

// Psychological trait definitions
export const psychologyTraitSchema = z.object({
  name: z.enum(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification']),
  weight: z.number().min(0).max(1).default(1),
  descriptionEn: z.string().max(200).optional(),
  descriptionHi: z.string().max(200).optional(),
});
export type PsychologyTrait = z.infer<typeof psychologyTraitSchema>;

// User segment definition (ML-derived)
export const petSegmentDefinitionSchema = z.object({
  id: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  nameEn: z.string().max(80),
  nameHi: z.string().max(80),
  descriptionEn: z.string().max(300),
  descriptionHi: z.string().max(300),
  traitProfile: z.record(z.enum(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification']), z.number().min(-1).max(1)),
  // Conversion rates per action for this segment
  conversionRates: z.record(z.enum(['topup', 'contest_entry', 'duel', 'series_purchase', 'referral']), z.number().min(0).max(1)).optional(),
  // Optimal timing
  optimalTiming: z.object({
    hours: z.array(z.number().int().min(0).max(23)).optional(),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
    frequencyPerDay: z.number().min(0).max(10).optional(),
  }).optional(),
  // Message templates that work best
  preferredTemplates: z.array(z.string()).optional(),
  size: z.number().int().min(0).default(0),
  lastUpdated: z.string().datetime().optional(),
});
export type PetSegmentDefinition = z.infer<typeof petSegmentDefinitionSchema>;

// Message template variant (for A/B testing)
export const messageVariantSchema = z.object({
  id: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  textEn: z.string().max(500),
  textHi: z.string().max(500),
  animation: z.enum(PET_ANIMATIONS),
  actionLabelEn: z.string().max(80),
  actionLabelHi: z.string().max(80),
  actionRoute: z.string().regex(/^(\/[a-zA-Z0-9/_:-]*)?$/).default(''),
  secondaryActionLabelEn: z.string().max(80).optional(),
  secondaryActionLabelHi: z.string().max(80).optional(),
  secondaryActionRoute: z.string().regex(/^(\/[a-zA-Z0-9/_:-]*)?$/).optional(),
  weight: z.number().min(0).max(100).default(100), // for bandit allocation
  // Performance tracking
  impressions: z.number().int().min(0).default(0),
  clicks: z.number().int().min(0).default(0),
  conversions: z.number().int().min(0).default(0),
  revenue: z.number().min(0).default(0),
});
export type MessageVariant = z.infer<typeof messageVariantSchema>;

// Message template (admin-controlled, supports A/B testing)
export const messageTemplateSchema = z.object({
  id: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  name: z.string().max(120),
  category: z.enum(['greeting', 'topup', 'contest', 'duel', 'series', 'referral', 'retention', 'celebration', 'streak_risk', 'skill_gap', 'social_proof', 'urgency', 'loss_aversion', 'personalized_offer']),
  variants: z.array(messageVariantSchema).min(1).max(10),
  variables: z.array(z.string()).default([]), // {{name}}, {{coins}}, {{streak}}, {{contestName}}, etc.
  conditions: z.array(z.object({
    field: z.string(),
    operator: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'nin', 'contains']),
    value: z.unknown(),
  })).default([]),
  priority: z.number().int().min(0).max(100).default(15),
  cooldownHours: z.number().int().min(0).max(168).default(24),
  // Targeting
  targetSegments: z.array(z.enum(PET_AUDIENCE_SEGMENTS)).max(17).default([]),
  targetRoutes: z.array(z.string().regex(/^\/[a-zA-Z0-9/_:*-]*$/)).max(12).default([]),
  // Psychology targeting
  targetTraits: z.record(z.enum(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification']), z.object({
    min: z.number().min(-1).max(1),
    max: z.number().min(-1).max(1),
  })).optional(),
  enabled: z.boolean().default(true),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type MessageTemplate = z.infer<typeof messageTemplateSchema>;

// Revenue optimization campaign
export const revenueCampaignSchema = z.object({
  id: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  name: z.string().max(120),
  type: z.enum(['topup', 'contest_entry', 'duel', 'series_purchase', 'referral', 'retention', 'cross_sell']),
  status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED']).default('DRAFT'),
  priority: z.number().int().min(0).max(100).default(20),
  // Targeting
  targetSegments: z.array(z.enum(PET_AUDIENCE_SEGMENTS)).max(17).default([]),
  targetRoutes: z.array(z.string().regex(/^\/[a-zA-Z0-9/_:*-]*$/)).max(12).default([]),
  targetTraits: z.record(z.enum(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification']), z.object({
    min: z.number().min(-1).max(1),
    max: z.number().min(-1).max(1),
  })).optional(),
  // Trigger conditions
  triggers: z.array(z.object({
    event: z.string(),
    conditions: z.array(z.object({
      field: z.string(),
      operator: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'nin', 'contains']),
      value: z.unknown(),
    })).default([]),
  })).min(1),
  // Message templates to use
  messageTemplates: z.array(z.string()).min(1), // template IDs
  // Revenue optimization
  revenueTarget: z.object({
    action: z.enum(['topup', 'contest_entry', 'duel', 'series_purchase', 'referral', 'retention', 'cross_sell']),
    minExpectedRevenue: z.number().min(0).optional(),
    conversionTarget: z.number().min(0).max(1).optional(),
  }),
  // Scheduling
  startsAt: z.string().datetime().nullable().default(null),
  endsAt: z.string().datetime().nullable().default(null),
  cooldownSeconds: z.number().int().min(60).max(604800).default(3600),
  maxImpressionsPerDay: z.number().int().min(1).max(10).default(1),
  maxImpressionsPerSession: z.number().int().min(1).max(5).default(1),
  hideAfterDismissals: z.number().int().min(1).max(10).default(2),
  // A/B testing
  variantWeights: z.record(z.string(), z.number().int().min(0).max(100)).default({}),
  // Performance tracking
  impressions: z.number().int().min(0).default(0),
  clicks: z.number().int().min(0).default(0),
  conversions: z.number().int().min(0).default(0),
  revenue: z.number().min(0).default(0),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type RevenueCampaign = z.infer<typeof revenueCampaignSchema>;

// A/B Experiment
export const abExperimentSchema = z.object({
  id: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  name: z.string().max(120),
  hypothesis: z.string().max(500),
  status: z.enum(['DRAFT', 'RUNNING', 'PAUSED', 'COMPLETED', 'ARCHIVED']).default('DRAFT'),
  // Traffic allocation
  trafficAllocation: z.number().min(0).max(1).default(1), // % of eligible users
  variants: z.array(z.object({
    id: z.string(),
    name: z.string(),
    weight: z.number().min(0).max(1), // sums to 1
    config: z.record(z.string(), z.unknown()), // variant-specific config overrides
  })).min(2).max(10),
  // Targeting
  targetSegments: z.array(z.enum(PET_AUDIENCE_SEGMENTS)).max(17).default([]),
  targetRoutes: z.array(z.string().regex(/^\/[a-zA-Z0-9/_:*-]*$/)).max(12).default([]),
  // Success metrics
  primaryMetric: z.enum(['conversion_rate', 'revenue_per_user', 'engagement_rate', 'retention_rate', 'ctr']),
  secondaryMetrics: z.array(z.enum(['conversion_rate', 'revenue_per_user', 'engagement_rate', 'retention_rate', 'ctr'])).default([]),
  minimumDetectableEffect: z.number().min(0).max(1).default(0.05),
  confidenceLevel: z.number().min(0).max(1).default(0.95),
  // Statistical
  statisticalTest: z.enum(['z_test', 'chi_square', 'bayesian']).default('bayesian'),
  // Results (populated during experiment)
  results: z.array(z.object({
    variantId: z.string(),
    users: z.number().int().min(0),
    conversions: z.number().int().min(0),
    revenue: z.number().min(0),
    pValue: z.number().optional(),
    isSignificant: z.boolean().optional(),
    lift: z.number().optional(),
  })).optional(),
  startedAt: z.string().datetime().nullable().default(null),
  endedAt: z.string().datetime().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ABExperiment = z.infer<typeof abExperimentSchema>;

// Behavioral rule (if-then logic for PET behavior)
export const behaviorRuleSchema = z.object({
  id: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  name: z.string().max(120),
  description: z.string().max(500),
  enabled: z.boolean().default(true),
  priority: z.number().int().min(0).max(100).default(10),
  // Condition (when to trigger)
  condition: z.object({
    // User psychology
    traits: z.record(z.enum(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification']), z.object({
      min: z.number().min(-1).max(1),
      max: z.number().min(-1).max(1),
    })).optional(),
    // User state
    userState: z.object({
      motivationLevel: z.enum(['low', 'medium', 'high']).optional(),
      frustrationLevel: z.object({ min: z.number().min(0).max(1), max: z.number().min(0).max(1) }).optional(),
      confidenceLevel: z.object({ min: z.number().min(0).max(1), max: z.number().min(0).max(1) }).optional(),
      urgencySignals: z.array(z.string()).optional(),
    }).optional(),
    // Context
    context: z.object({
      route: z.string().optional(),
      timeOfDay: z.object({ min: z.number().int().min(0).max(23), max: z.number().int().min(0).max(23) }).optional(),
      dayOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
      recentActions: z.array(z.string()).optional(),
    }).optional(),
    // Segment membership
    segments: z.array(z.enum(PET_AUDIENCE_SEGMENTS)).optional(),
    // Custom expression (evaluated at runtime)
    customExpression: z.string().optional(),
  }),
  // Action (what to do)
  action: z.object({
    type: z.enum(['show_message', 'highlight_element', 'navigate', 'trigger_campaign', 'update_trait', 'schedule_followup', 'suppress_pet']),
    messageTemplateId: z.string().optional(),
    elementAnchor: z.string().optional(),
    route: z.string().optional(),
    campaignId: z.string().optional(),
    traitUpdate: z.record(z.enum(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification']), z.number().min(-0.1).max(0.1)).optional(),
    followupDelayMinutes: z.number().int().min(0).max(1440).optional(),
  }),
  // Cooldown
  cooldownHours: z.number().int().min(0).max(168).default(24),
  // Performance tracking
  triggers: z.number().int().min(0).default(0),
  conversions: z.number().int().min(0).default(0),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type BehaviorRule = z.infer<typeof behaviorRuleSchema>;

// Collective learning model (server-side, synced to client)
export const collectiveLearningModelSchema = z.object({
  version: z.number().int().min(0),
  trainedAt: z.string().datetime(),
  trainingSamples: z.number().int().min(0),
  // Segment response rates: segment -> action -> rate
  segmentResponseRates: z.record(z.string(), z.record(z.string(), z.number().min(0).max(1))).default({}),
  // Optimal timing: action -> {hour, dayOfWeek, frequency}
  optimalTiming: z.record(z.string(), z.object({
    hours: z.array(z.number().int().min(0).max(23)),
    daysOfWeek: z.array(z.number().int().min(0).max(6)),
    frequencyPerDay: z.number().min(0).max(10),
  })).default({}),
  // Message effectiveness: templateId -> {impressions, clicks, conversions, revenue}
  messageEffectiveness: z.record(z.string(), z.object({
    impressions: z.number().int().min(0),
    clicks: z.number().int().min(0),
    conversions: z.number().int().min(0),
    revenue: z.number().min(0),
    ctr: z.number().min(0).max(1),
    cvr: z.number().min(0).max(1),
    rpm: z.number().min(0),
  })).default({}),
  // Revenue drivers: condition -> action -> lift
  revenueDrivers: z.array(z.object({
    condition: z.string(),
    action: z.string(),
    lift: z.number(),
    confidence: z.number().min(0).max(1),
    samples: z.number().int().min(0),
  })).default([]),
  // Bandit arms: context -> arms
  banditArms: z.record(z.string(), z.object({
    arms: z.array(z.object({
      action: z.string(),
      reward: z.number(),
      pulls: z.number().int().min(0),
      ucb: z.number(),
    })),
    context: z.string(),
  })).default({}),
  // Psychology model (trait -> segment mapping)
  psychologyModel: z.object({
    traitWeights: z.record(z.enum(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification']), z.number()),
    segmentCentroids: z.record(z.string(), z.record(z.enum(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification']), z.number())),
  }).optional(),
});
export type CollectiveLearningModel = z.infer<typeof collectiveLearningModelSchema>;

// User psychology profile (per user, stored locally + synced)
export const userPsychologyProfileSchema = z.object({
  userId: z.string(),
  // Core traits (Big Five + Gaming)
  traits: z.object({
    openness: z.number().min(0).max(1),
    conscientiousness: z.number().min(0).max(1),
    extraversion: z.number().min(0).max(1),
    agreeableness: z.number().min(0).max(1),
    neuroticism: z.number().min(0).max(1),
    competitiveness: z.number().min(0).max(1),
    lossAversion: z.number().min(0).max(1),
    instantGratification: z.number().min(0).max(1),
  }),
  // Behavioral segments (ML-derived)
  segments: z.array(z.string()).default([]),
  // Revenue propensity
  revenuePropensity: z.object({
    topupProbability: z.number().min(0).max(1),
    contestEntryProbability: z.number().min(0).max(1),
    duelProbability: z.number().min(0).max(1),
    seriesPurchaseProbability: z.number().min(0).max(1),
    referralProbability: z.number().min(0).max(1),
    ltvPrediction: z.number().min(0),
  }),
  // Contextual state
  currentState: z.object({
    motivationLevel: z.enum(['low', 'medium', 'high']),
    frustrationLevel: z.number().min(0).max(1),
    confidenceLevel: z.number().min(0).max(1),
    urgencySignals: z.array(z.string()).default([]),
  }),
  // Interaction embedding (for similarity)
  interactionEmbedding: z.array(z.number()).length(128).optional(),
  // Metadata
  updatedAt: z.number().int(),
  version: z.number().int(),
});
export type UserPsychologyProfile = z.infer<typeof userPsychologyProfileSchema>;

// Analytics event (sent to server)
export const petAnalyticsEventSchema = z.object({
  userId: z.string(),
  sessionId: z.string(),
  timestamp: z.number().int(),
  eventType: z.enum(['impression', 'click', 'dismiss', 'conversion', 'revenue']),
  context: z.object({
    route: z.string(),
    petState: z.string(),
    triggerId: z.string(),
    variantId: z.string(),
    experimentId: z.string().optional(),
  }),
  userPsychology: userPsychologyProfileSchema, // snapshot at event time
  outcome: z.object({
    action: z.string(),
    revenue: z.number().min(0).optional(),
    coinsSpent: z.number().int().min(0).optional(),
    timeToAction: z.number().int().min(0).optional(),
  }).optional(),
});
export type PetAnalyticsEvent = z.infer<typeof petAnalyticsEventSchema>;

// Analytics configuration
export const petAnalyticsConfigSchema = z.object({
  enabled: z.boolean().default(true),
  eventBatchSize: z.number().int().min(1).max(500).default(50),
  flushIntervalSeconds: z.number().int().min(5).max(3600).default(30),
  piiHashing: z.boolean().default(true),
  consentRequired: z.boolean().default(true),
});
export type PetAnalyticsConfig = z.infer<typeof petAnalyticsConfigSchema>;

// Revenue optimization parameters
export const revenueOptimizationSchema = z.object({
  enabled: z.boolean().default(false),
  topup: z.object({
    enabled: z.boolean().default(true),
    minShortfallCoins: z.number().int().min(0).default(50),
    urgencyThresholdMinutes: z.number().int().min(0).max(1440).default(60),
    socialProofEnabled: z.boolean().default(true),
    packRecommendationStrategy: z.enum(['ml_optimized', 'highest_value', 'cheapest', 'most_popular']).default('ml_optimized'),
  }),
  contests: z.object({
    enabled: z.boolean().default(true),
    winProbabilityThreshold: z.number().min(0).max(1).default(0.35),
    freeEntryPriority: z.boolean().default(true),
    formatPreferenceWeight: z.number().min(0).max(1).default(0.3),
    skillMatchWeight: z.number().min(0).max(1).default(0.5),
  }),
  duels: z.object({
    enabled: z.boolean().default(true),
    ratingBandWidth: z.number().int().min(10).max(500).default(100),
    quickMatchPreference: z.boolean().default(true),
    coinBattlePromotion: z.boolean().default(true),
  }),
  series: z.object({
    enabled: z.boolean().default(true),
    freePreviewHook: z.boolean().default(true),
    contentGapThreshold: z.number().min(0).max(1).default(0.25),
    priceAnchorStrategy: z.enum(['value_based', 'discount', 'premium']).default('value_based'),
  }),
  referrals: z.object({
    enabled: z.boolean().default(true),
    viralCoefficientTarget: z.number().min(0).max(5).default(1.2),
    incentiveClarity: z.boolean().default(true),
    sharingEase: z.boolean().default(true),
    milestoneRewards: z.boolean().default(true),
  }),
});
export type RevenueOptimization = z.infer<typeof revenueOptimizationSchema>;

// Psychology profiling configuration
export const psychologyProfilingSchema = z.object({
  enabled: z.boolean().default(false),
  traits: z.array(z.enum(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification'])).default(['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification']),
  segmentDefinitions: z.array(petSegmentDefinitionSchema).default([]),
  updateIntervalHours: z.number().int().min(1).max(168).default(24),
});
export type PsychologyProfiling = z.infer<typeof psychologyProfilingSchema>;

// Collective learning configuration
export const collectiveLearningConfigSchema = z.object({
  enabled: z.boolean().default(false),
  modelVersion: z.number().int().min(0).default(0),
  retrainIntervalHours: z.number().int().min(1).max(8760).default(168),
  minSamplesForUpdate: z.number().int().min(100).max(100000).default(1000),
  explorationRate: z.number().min(0).max(1).default(0.1),
  featureFlags: z.object({
    onDeviceInference: z.boolean().default(false),
    federatedLearning: z.boolean().default(false),
    realTimePersonalization: z.boolean().default(true),
  }).default(() => ({
    onDeviceInference: false,
    federatedLearning: false,
    realTimePersonalization: true,
  })),
});
export type CollectiveLearningConfig = z.infer<typeof collectiveLearningConfigSchema>;

export const petArbitrationConfigSchema = z.object({
  silenceThreshold: z.number().min(0).max(100).default(14),
  quietHoursStartIst: z.number().int().min(0).max(23).default(22),
  quietHoursEndIst: z.number().int().min(0).max(23).default(7),
  respectQuietHours: z.boolean().default(false),
  maxWeeklyPromotions: z.number().int().min(0).max(30).default(7),
  mutualExclusionWindowSeconds: z.number().int().min(0).max(3600).default(180),
  recommendationWeights: z
    .object({
      unfinishedAttempt: z.number().min(0).max(5).default(1.4),
      mistakeReview: z.number().min(0).max(5).default(1.2),
      activeDiscount: z.number().min(0).max(5).default(1.1),
      freeSeries: z.number().min(0).max(5).default(1.0),
      enrolledContinuation: z.number().min(0).max(5).default(1.15),
      upcomingContest: z.number().min(0).max(5).default(1.0),
      freeDuel: z.number().min(0).max(5).default(0.95),
      referral: z.number().min(0).max(5).default(0.85),
    })
    .default(() => ({
      unfinishedAttempt: 1.4,
      mistakeReview: 1.2,
      activeDiscount: 1.1,
      freeSeries: 1.0,
      enrolledContinuation: 1.15,
      upcomingContest: 1.0,
      freeDuel: 0.95,
      referral: 0.85,
    })),
});
export type PetArbitrationConfig = z.infer<typeof petArbitrationConfigSchema>;

export const petAssetConfigSchema = z.object({
  scaleMobile: z.number().int().min(56).max(120).default(80),
  scaleDesktop: z.number().int().min(64).max(140).default(96),
  disabledAnimations: z.array(z.enum(PET_ANIMATIONS)).default([]),
  preferredReducedMotionPose: z.enum(PET_ANIMATIONS).default('Idle_and_Blinking'),
});
export type PetAssetConfig = z.infer<typeof petAssetConfigSchema>;

export const petConfigSchema = z
  .object({
    enabled: z.boolean(),
    name: z.string().min(1).max(30),
    assetVersion: z.literal(1),
    speed: z.number().min(0.5).max(2),
    greetingHours: z.number().min(1).max(720),
    greetingDelayMs: z.number().int().min(0).max(3000).default(1400),
    alwaysGreetOnOpen: z.boolean().default(true),
    cooldownSeconds: z.number().min(60).max(86400),
    maxAppearances: z.number().int().min(0).max(10),
    maxUnsolicitedPerSession: z.number().int().min(0).max(10).default(2),
    minSecondsBetweenUnsolicited: z.number().int().min(15).max(3600).default(90),
    maxPromotionsPerDay: z.number().int().min(0).max(10).default(2),
    maxPromotionsPerSession: z.number().int().min(0).max(5).default(1),
    quietAfterDismissals: z.number().int().min(1).max(10).default(2),
    idleSeconds: z.number().min(10).max(120),
    dock: z.enum(['left', 'right']),
    rolloutPercent: z.number().int().min(0).max(100),
    experiment: z.string().regex(/^[a-z0-9_-]{1,40}$/),
    celebrate: z.boolean(),
    recommendations: z.boolean(),
    promotionsEnabled: z.boolean().default(false),
    peekingEnabled: z.boolean().default(true),
    peekZones: z.array(z.enum(PET_PEEK_ZONES)).min(1).max(5).default([...PET_PEEK_ZONES]),
    idlePeekSeconds: z.number().int().min(30).max(1800).default(90),
    peekProbability: z.number().min(0).max(1).default(0.35),
    autonomyEnabled: z.boolean().default(true),
    notificationsEnabled: z.boolean().default(true),
    scrollSuggestionsEnabled: z.boolean().default(true),
    supportEnabled: z.boolean().default(true),
    safeZones: z
      .array(z.enum(['dock', 'upper-right', 'middle-right', 'lower-right', 'middle-left', 'upper-left', 'top-bell']))
      .min(1)
      .default(['dock', 'upper-right', 'middle-right', 'lower-right', 'middle-left', 'upper-left']),
    customStrings: petCustomStringsSchema.default(() => petCustomStringsSchema.parse({})),
    knowledge: z.array(petKnowledgeSchema).max(60).default(() => PET_DEFAULT_KNOWLEDGE),
    eventRules: z.array(petEventRuleSchema).max(100).default(() => PET_DEFAULT_EVENT_RULES),
    campaigns: z.array(petCampaignSchema).max(40).default([]),
    tutorials: z.array(petTutorialSchema).max(200),
    // ===== NEW INTELLIGENCE SYSTEM CONFIG =====
    // Message template system (admin-controlled)
    messageTemplates: z.array(messageTemplateSchema).max(200).default([]),
    // Psychological profiling
    psychologyProfiling: psychologyProfilingSchema.default(() => psychologyProfilingSchema.parse({})),
    // Revenue optimization campaigns
    revenueCampaigns: z.array(revenueCampaignSchema).max(100).default([]),
    // A/B Testing framework
    experiments: z.array(abExperimentSchema).max(50).default([]),
    // Behavioral rules engine
    behaviorRules: z.array(behaviorRuleSchema).max(200).default([]),
    // Collective learning configuration
    collectiveLearning: collectiveLearningConfigSchema.default(() => collectiveLearningConfigSchema.parse({})),
    // Analytics configuration
    analytics: petAnalyticsConfigSchema.default(() => petAnalyticsConfigSchema.parse({})),
    // Revenue optimization parameters
    revenueOptimization: revenueOptimizationSchema.default(() => revenueOptimizationSchema.parse({})),
    // Centralized decision arbitration & priority weights
    arbitration: petArbitrationConfigSchema.default(() => petArbitrationConfigSchema.parse({})),
    // Animation & visual sprite settings
    assetConfig: petAssetConfigSchema.default(() => petAssetConfigSchema.parse({})),
  })
  .superRefine((v, c) => {
    const ids = new Set(v.tutorials.map((t) => t.id));
    if (ids.size !== v.tutorials.length) c.addIssue({ code: 'custom', message: 'Duplicate tutorial ID', path: ['tutorials'] });
    for (const t of v.tutorials) {
      if (t.next && (!ids.has(t.next) || t.next === t.id)) {
        c.addIssue({ code: 'custom', message: 'Invalid next step', path: ['tutorials'] });
      }
    }
    const kIds = new Set(v.knowledge.map((k) => k.id));
    if (kIds.size !== v.knowledge.length) c.addIssue({ code: 'custom', message: 'Duplicate knowledge ID', path: ['knowledge'] });
    const cIds = new Set(v.campaigns.map((camp) => camp.id));
    if (cIds.size !== v.campaigns.length) c.addIssue({ code: 'custom', message: 'Duplicate campaign ID', path: ['campaigns'] });
    // New intelligence fields
    const mtIds = new Set(v.messageTemplates.map((m) => m.id));
    if (mtIds.size !== v.messageTemplates.length) c.addIssue({ code: 'custom', message: 'Duplicate message template ID', path: ['messageTemplates'] });
    const rcIds = new Set(v.revenueCampaigns.map((c) => c.id));
    if (rcIds.size !== v.revenueCampaigns.length) c.addIssue({ code: 'custom', message: 'Duplicate revenue campaign ID', path: ['revenueCampaigns'] });
    const expIds = new Set(v.experiments.map((e) => e.id));
    if (expIds.size !== v.experiments.length) c.addIssue({ code: 'custom', message: 'Duplicate experiment ID', path: ['experiments'] });
    const brIds = new Set(v.behaviorRules.map((r) => r.id));
    if (brIds.size !== v.behaviorRules.length) c.addIssue({ code: 'custom', message: 'Duplicate behavior rule ID', path: ['behaviorRules'] });
  });

export type PetConfig = z.infer<typeof petConfigSchema>;
export type PetTutorial = z.infer<typeof petTutorialSchema>;

export const petPreferencesSchema = z.object({
  hidden: z.boolean().default(false),
  paused: z.boolean().default(false),
  reducedMotion: z.boolean().default(false),
  muted: z.boolean().default(false),
  promotionsDisabled: z.boolean().default(false),
  personalizationConsent: z.boolean().default(true),
  telemetryConsent: z.boolean().default(true),
});
export const petPreferencesPatchSchema = petPreferencesSchema.partial();
export type PetPreferences = z.infer<typeof petPreferencesSchema>;
export type PetPreferencesPatch = z.infer<typeof petPreferencesPatchSchema>;
export const PET_DEFAULT_PREFERENCES: PetPreferences = {
  hidden: false,
  paused: false,
  reducedMotion: false,
  muted: false,
  promotionsDisabled: false,
  personalizationConsent: true,
  telemetryConsent: true,
};

export const PET_EVENT_NAMES = [
  'greeting',
  'interaction',
  'tutorial_started',
  'tutorial_completed',
  'tutorial_acknowledged',
  'tutorial_expired',
  'tutorial_skipped',
  'tutorial_dismissed',
  'target_interacted',
  'recommendation_followed',
  'hidden',
  'recalled',
  'asset_failure',
  'feature_discovered',
  'notification_opened',
  'notification_skipped',
  'scroll_suggested',
  'support_started',
  'support_submitted',
  'level_up',
  'personal_best',
  'daily_goal_completed',
  'unfinished_resumed',
  'weak_topic_practiced',
  'element_clicked',
  'navigation_step',
  'ad_suggested',
  'ad_clicked',
  'topup_suggested',
  'topup_clicked',
  'referral_suggested',
  'referral_clicked',
  'referral_shared',
  'referral_code_copied',
  'contest_suggested',
  'contest_clicked',
  'duel_suggested',
  'duel_clicked',
  'coin_stage_advanced',
  'coin_shortfall_detected',
  'topup_pack_compared',
  'payment_failed',
  'checkout_resumed',
  'payment_succeeded',
  'campaign_impression',
  'campaign_clicked',
  'campaign_dismissed',
  'campaign_converted',
  'promotions_opted_out',
  'silence_chosen',
  'premium_series_viewed',
  'event_discovered',
  'daily_reward_hint',
  'rewarded_ad_shown',
  'rewarded_ad_completed',
] as const;

export interface PetContestSummary {
  slug: string;
  titleEn: string;
  titleHi: string | null;
  status: string;
  format: string;
  entryMode: 'FREE' | 'PAID';
  entryCoins: number;
  prizePoolCoins: number;
  topRewardEn: string | null;
  topRewardHi: string | null;
  startsAt: string;
  minutesUntilStart: number;
  questionCount: number;
  durationMinutes: number;
  seatsLeft: number;
  rulesSummaryEn: string | null;
  rulesSummaryHi: string | null;
  registered: boolean;
}

export interface PetPromotionSummary {
  id: string;
  placement: 'HOME_CAROUSEL' | 'EVENT_AD' | 'HERO_CAROUSEL' | 'STORE_CAROUSEL';
  tagEn: string | null;
  tagHi: string | null;
  titleEn: string;
  titleHi: string | null;
  subtitleEn: string | null;
  subtitleHi: string | null;
  ctaEn: string | null;
  ctaHi: string | null;
  linkType: string;
  linkTarget: string | null;
  active?: boolean;
  videoUrl?: string | null;
  interactiveOverlay?: {
    type: 'COUNTDOWN' | 'CTA' | 'PROGRESS';
    config: Record<string, unknown>;
  };
}

export interface PetCampaignSummary {
  id: string;
  name: string;
  type: PetCampaignType;
  priority: number;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  ctaLabelEn: string;
  ctaLabelHi: string;
  actionId: PetActionId;
  actionRoute: string;
  routes?: string[];
  linkedPackId: string;
  linkedSeriesSlug: string;
  linkedTournamentSlug: string;
  couponCode: string;
  cooldownSeconds: number;
  maxImpressionsPerDay: number;
  maxImpressionsPerSession: number;
  hideAfterDismissals: number;
  variantId?: string;
}

export interface PetServerRecommendation {
  id: string;
  funnel: PetFunnelGoal;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  ctaEn: string;
  ctaHi: string;
  route: string;
  subTab?: string | null;
  anchorId?: string | null;
  actionId?: PetActionId;
  priority: number;
  campaignId?: string | null;
  variantId?: string | null;
  ruleId?: string | null;
  expectedValueScore?: number;
  reasonCode: string;
}

export interface PetContextDto {
  generatedAt: string;
  companionEnabled?: boolean;
  configDigest?: string;
  runtimeSettings?: {
    enabled: boolean;
    promotionsEnabled: boolean;
    recommendations: boolean;
    celebrate: boolean;
    peekingEnabled: boolean;
    autonomyEnabled: boolean;
    notificationsEnabled: boolean;
    scrollSuggestionsEnabled: boolean;
    supportEnabled: boolean;
    speed: number;
    greetingHours: number;
    greetingDelayMs: number;
    alwaysGreetOnOpen: boolean;
    cooldownSeconds: number;
    maxAppearances: number;
    maxUnsolicitedPerSession: number;
    minSecondsBetweenUnsolicited: number;
    maxPromotionsPerDay: number;
    maxPromotionsPerSession: number;
    quietAfterDismissals: number;
    idleSeconds: number;
    idlePeekSeconds: number;
    peekProbability: number;
    dock: 'left' | 'right';
    rolloutPercent: number;
    peekZones: PetPeekZone[];
    safeZones: string[];
    arbitration?: PetArbitrationConfig;
    assetConfig?: PetAssetConfig;
    consentRequired?: boolean;
    analyticsEnabled?: boolean;
    psychologyEnabled?: boolean;
    collectiveEnabled?: boolean;
    revenueEnabled?: boolean;
  };
  user: {
    id: string;
    firstName: string;
    displayName: string;
    language: 'EN' | 'HI';
    audience: 'SCHOOL' | 'EXAM' | null;
    classLevel: number | null;
    examNames: { en: string; hi: string | null }[];
    xp: number;
    level: number;
    xpForNextLevel: number;
    xpIntoLevel: number;
    streakDays: number;
    dailyGoalQuestions: number;
    answeredToday: number;
    goalCompletedToday: boolean;
    accountAgeDays?: number;
    isMinor?: boolean;
    minorTopUpAllowed?: boolean;
    minorPaidEntryAllowed?: boolean;
    onboarded?: boolean;
    guardianConsent?: boolean;
    dobSet?: boolean;
    emailVerified?: boolean;
    referredByClaimed?: boolean;
  };
  learning: {
    testsCompleted: number;
    averageAccuracy: number;
    lastScorePercent: number | null;
    bestScorePercent: number | null;
    isLatestPersonalBest: boolean;
    daysSinceLastActivity: number | null;
    unfinishedAttempt: {
      attemptId: string;
      titleEn: string;
      titleHi: string | null;
      answered: number;
      total: number;
      deadlineAt?: string | null;
    } | null;
    openAttemptsCount?: number;
    enrolledSeries: {
      slug: string;
      titleEn: string;
      titleHi: string | null;
      completedTests: number;
      totalTests: number;
    } | null;
    weakSubject: {
      id: string;
      nameEn: string;
      nameHi: string | null;
      accuracy: number;
      correct: number;
      attempted: number;
    } | null;
    weakSubjects?: {
      id: string;
      nameEn: string;
      nameHi: string | null;
      accuracy: number;
      correct: number;
      attempted: number;
    }[];
    weakTopics?: {
      id: string;
      nameEn: string;
      nameHi: string | null;
      subjectNameEn: string;
      accuracy: number;
      attempted: number;
    }[];
    recentAttempts?: {
      attemptId: string;
      titleEn: string;
      titleHi: string | null;
      scorePercent: number;
      totalQuestions: number;
      submittedAt: string;
    }[];
    mistakesCount: number;
    missions: {
      id: string;
      titleEn: string;
      titleHi: string | null;
      done: boolean;
      progress: number;
      target: number;
      xp: number;
    }[];
  };
  competitions: {
    liveCount: number;
    upcomingCount: number;
    upcomingRegistered: {
      slug: string;
      titleEn: string;
      titleHi: string | null;
      startsAt: string;
      minutesUntilStart: number;
    }[];
    featuredContests: (PetContestSummary & {
      registrationClosesAt?: string | null;
      endsAt?: string | null;
      proctorMode?: string | null;
      eligible?: boolean;
      ineligibleReasonEn?: string | null;
      ineligibleReasonHi?: string | null;
    })[];
  };
  duels: {
    enabled: boolean;
    paidEnabled: boolean;
    rating: number;
    tierName: string;
    tierNameHi: string;
    wins: number;
    streak: number;
    losses?: number;
    draws?: number;
    waitingRoomsTotal?: number;
    openRoomsTotal?: number;
    eligibleForPaid?: boolean;
    paidIneligibleReasonEn?: string | null;
    paidIneligibleReasonHi?: string | null;
    duelEntriesToday?: number;
    maxEntriesPerDay?: number | null;
    maxEntryCoinsPerDay?: number | null;
    isEarnedOnly?: boolean;
    pendingFriendInvites?: number;
    activePaidRoom?: { id: string; status: string; duelId: string | null } | null;
    activeBattleId?: string | null;
    competeMode?: string | null;
    selectedExamNameEn?: string | null;
    selectedSubjectNameEn?: string | null;
    selectedTopicNameEn?: string | null;
    subjectRating?: number | null;
    dailyChallengeCompleted?: boolean;
    cheapestPaidOffer: {
      id: string;
      titleEn: string;
      titleHi: string | null;
      entryCoins: number;
      prizeCoins: number;
      questionCount: number;
      openRooms?: number;
      waitingRooms?: number;
      eligible?: boolean;
    } | null;
  };
  promotions: {
    ads: PetPromotionSummary[];
  };
  notifications: {
    unreadCount: number;
    recentUnread: {
      id: string;
      category: string;
      titleEn: string;
      titleHi: string | null;
      link: string | null;
      createdAt: string;
    }[];
  };
  support: {
    ticketsEnabled: boolean;
    contactEmail: string;
    hoursEn: string;
    hoursHi: string;
    openTicketsCount: number;
    latestTicket: {
      id: string;
      subject: string;
      category: string;
      status: string;
      updatedAt: string;
    } | null;
    faqs: {
      id: string;
      category: string;
      questionEn: string;
      questionHi: string | null;
      answerEn: string;
      answerHi: string | null;
    }[];
  };
  wallet: {
    enabled: boolean;
    coinBalanceSummaryVisible: boolean;
    availableCoins: number;
    earnedCoins: number;
    purchasedCoins: number;
    withdrawableCoins: number;
    heldCoins?: number;
    frozen?: boolean;
    frozenReason?: string | null;
    topUpEnabled: boolean;
    redemptionsEnabled: boolean;
    upiPayoutsEnabled: boolean;
    coinValuePaise: number;
    minRedemptionCoins?: number;
    maxRedemptionsPerDay?: number;
    maxTopUpPaisePerDay?: number;
    automaticCoinGrantsEnabled?: boolean;
    minorTopUpAllowed?: boolean;
    pendingRedemptionsCount?: number;
    cheapestPack: {
      id: string;
      titleEn: string;
      titleHi: string | null;
      coins: number;
      bonusCoins: number;
      pricePaise: number;
    } | null;
  };
  referral: {
    enabled: boolean;
    code: string | null;
    totalFriends: number;
    totalCoinsEarned: number;
    signupBonusCoins: number;
    referrerSignupBonusCoins: number;
    tierAPercent: number;
    tierBPercent: number;
    tierCPercent: number;
    pendingFriends?: number;
    qualifiedFriends?: number;
    minWithdrawalForCommissionPaise?: number;
    automaticCoinGrantsEnabled?: boolean;
    canClaimInviteCode?: boolean;
    shareUrl?: string;
    termsSummaryEn?: string;
    termsSummaryHi?: string;
  };
  commerce?: {
    paidOrdersCount: number;
    topupOrdersCount: number;
    lastOrder: {
      id: string;
      kind: string;
      status: 'CREATED' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
      amountPaise: number;
      descriptionEn: string;
      createdAt: string;
      updatedAt: string;
    } | null;
    pendingOrFailedOrder: {
      id: string;
      kind: string;
      status: 'CREATED' | 'FAILED';
      amountPaise: number;
      descriptionEn: string;
      createdAt: string;
      expiresAt?: string | null;
      refId?: string | null;
    } | null;
    ownedSeriesIds: string[];
    recommendedSeries: {
      id: string;
      slug: string;
      titleEn: string;
      titleHi: string | null;
      pricePaise: number;
      basePricePaise?: number;
      mrpPaise: number | null;
      priceCoins: number;
      mrpCoins: number | null;
      freeTestCount: number;
      totalTests: number;
      examNameEn: string | null;
      examNameHi: string | null;
      activeDiscountEventSlug?: string | null;
    }[];
    activeDiscountEvents?: {
      id: string;
      slug: string;
      titleEn: string;
      titleHi: string | null;
      badgeEn: string | null;
      badgeHi: string | null;
      discountType: 'PERCENT' | 'FLAT_PAISE';
      percentOff: number | null;
      amountOffPaise: number | null;
      endsAt: string;
      seriesCount: number;
    }[];
    activeCoupons?: {
      code: string;
      discountType: 'PERCENT' | 'FLAT_PAISE';
      percentOff: number | null;
      amountOffPaise: number | null;
      endsAt: string | null;
      stackWithCoupon: boolean;
    }[];
    bookmarkedSeries?: { id: string; slug: string; titleEn: string; pricePaise: number }[];
    recentlyViewedSeries?: { id: string; slug: string; titleEn: string; pricePaise: number }[];
    expiringEnrollments?: { slug: string; titleEn: string; expiresAt: string; daysRemaining: number }[];
    packs: {
      id: string;
      titleEn: string;
      titleHi: string | null;
      coins: number;
      bonusCoins: number;
      pricePaise: number;
      badgeEn: string | null;
      badgeHi: string | null;
      coinsPerRupee: number;
    }[];
    nextReward?: {
      id: string;
      titleEn: string;
      titleHi: string | null;
      coinCost: number;
      kind?: string;
      allowPurchasedCoins?: boolean;
      eligible?: boolean;
    } | null;
  };
  dailyRewards?: {
    enabled: boolean;
    streakCount: number;
    dailyClaimable: boolean;
    nextDailyCoins: number;
    earnedTodayCoins?: number;
    dailyEarnCap?: number;
    claimableMissionsCount: number;
    milestones: {
      days: number;
      coins: number;
      reached: boolean;
    }[];
  };
  rewardedAds?: {
    available: boolean;
    provider: string | null;
    dailyRemaining: number;
    dailyCap: number;
    cooldownRemainingSeconds: number;
    rewardCoins: number;
  };
  memory?: {
    sessionsCount: number;
    lastRoute: string | null;
    dismissalCounts: Record<string, number>;
    suppressedUntil: string | null;
    lastProactiveAt: string | null;
  };
  promotionAuth?: {
    authorized: boolean;
    reason: string;
    sessionCap: number;
    dailyCap: number;
    usedToday: number;
    minIntervalSeconds: number;
    cohort: 'control' | 'treatment';
    experiment: string;
    assignedVariants?: Record<string, string>;
    matchedRuleIds?: string[];
    campaigns: PetCampaignSummary[];
  };
  intelligenceHints?: {
    primaryFunnel?: PetFunnelGoal | null;
    bestHourIst?: number | null;
    recommendations: PetServerRecommendation[];
    activeSignals?: {
      totalActiveMinutes: number;
      avgPageDwellSec: number;
      topRoutes: string[];
      preferredSurface?: string | null;
    };
  };
}

export function petCohort(id: string, experiment: string) {
  let h = 2166136261;
  for (const c of `${experiment}:${id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) % 100;
}

export function petRouteMatches(pattern: string, route: string) {
  const a = pattern.split('/');
  const b = route.split('/');
  return a.length === b.length && a.every((part, i) => part.startsWith(':') || part === b[i]);
}

export function petProtectedRoute(route: string) {
  // Protected routes: exam, duels/play, tournament entry/join (not results), wallet topup/reward, orders detail
  // NOT protected: tournament results/leaderboard, wallet overview, orders list, result pages
  return /^\/(exam|duels\/play|tournament\/[^/]+\/(join|register|entry)|wallet\/(topup|reward)|orders\/[^/]+)(\/|$)/.test(route);
}

const tutorials: PetTutorial[] = [
  // ── HOME PAGE (newcomer guided funnel — personalized, gradual, auto-scrollable) ──
  {
    id: 'home.welcome',
    route: '/home',
    anchor: 'home.daily_progress',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'home.coins_intro',
    priority: 10,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Welcome! This card tracks your daily questions, XP and study streak. Complete daily goals to unlock level-up rewards.',
    hi: 'स्वागत है! यहाँ आपके दैनिक प्रश्न, XP और स्ट्रीक दिखते हैं। रोज़ लक्ष्य पूरा करें और लेवल-अप इनाम जीतें।',
  },
  {
    id: 'home.coins_intro',
    route: '/home',
    anchor: 'home.coins',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'home.referral_intro',
    priority: 9,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Tap your gold Coin balance anytime. Coins unlock paid Olympiads & 1v1 Coin Battles — and earned Coins redeem for prizes & payouts!',
    hi: 'ऊपर अपने कॉइन बैलेंस को कभी भी दबाएँ। कॉइन से पेड ओलंपियाड और 1v1 मुकाबले खुलते हैं — अर्जित कॉइन इनाम और निकासी में बदलते हैं!',
  },
  {
    id: 'home.referral_intro',
    route: '/home',
    anchor: 'home.referral',
    animation: 'Thinking',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'home.practice',
    priority: 8,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Refer & Earn explains the current program. Review its qualifying actions, limits and reward eligibility before inviting friends.',
    hi: 'दोस्तों को आमंत्रित करने से पहले रेफ़रल कार्यक्रम की लागू शर्तें, सीमाएँ और इनाम की पात्रता देखें।',
  },
  {
    id: 'home.practice',
    route: '/home',
    anchor: 'home.practice',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'interact',
    continueRoute: '/store',
    continueAnchorId: 'store.overview',
    funnel: 'series_purchase',
    next: 'practice.1',
    priority: 7,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 2,
    en: 'Explore curated Practice test series tailored to your exam — tap here or continue to Practice Store to pick a free sample or discounted pack!',
    hi: 'अपनी परीक्षा के अनुसार अभ्यास टेस्ट सीरीज़ देखें — आगे प्रैक्टिस स्टोर में मुफ़्त सैंपल या छूट पैक चुनें!',
  },
  {
    id: 'home.compete',
    route: '/home',
    anchor: 'home.battle',
    animation: 'Pointing_Right',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'home.nav_arena',
    priority: 6,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 1,
    en: 'Explore 1v1 Battles and scheduled contests here — always review entry fees, rules, and eligibility before registering.',
    hi: 'यहाँ 1v1 मुकाबले और प्रतियोगिताएँ देखें — जुड़ने से पहले शुल्क, नियम और पात्रता ज़रूर जाँचें।',
  },
  {
    id: 'home.nav_arena',
    route: '/home',
    anchor: 'nav.arena',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    continueRoute: '/arena',
    continueAnchorId: 'arena.overview',
    funnel: 'contest',
    next: 'arena.1',
    priority: 5,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 2,
    en: 'Tap Compete on the navigation bar — let’s continue into Test Wars, 1v1 Quiz Battles, Coin Duels, and Leagues!',
    hi: 'प्रतियोगिता टैब दबाएँ — चलिए टेस्ट वार, 1v1 क्विज़ बैटल, कॉइन ड्यूल और लीग देखते हैं!',
  },
  // Legacy refresher chain for returning learners (manual trigger so home stays clean)
  {
    id: 'home.1',
    route: '/home',
    anchor: 'home.practice',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'home.2',
    priority: 3,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Pick a topic or test series in Practice tests to warm up.',
    hi: 'अभ्यास के लिए विषय या टेस्ट सीरीज़ चुनें।',
  },
  {
    id: 'home.2',
    route: '/home',
    anchor: 'home.mistakes',
    animation: 'Pointing_Right',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'home.3',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'After each test, tap Fix mistakes to review missed questions.',
    hi: 'हर टेस्ट के बाद गलत हुए प्रश्नों को सुधारने के लिए यहाँ देखें।',
  },
  {
    id: 'home.3',
    route: '/home',
    anchor: 'home.notifications',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Check Notifications for contest alerts, duel challenges and payout updates.',
    hi: 'प्रतियोगिता अलर्ट, मुकाबले की चुनौतियाँ और भुगतान अपडेट के लिए सूचनाएँ देखें।',
  },
  // ── COMPETE / ARENA ────────────────────────────────────────────────────────
  {
    id: 'arena.1',
    route: '/arena',
    anchor: 'arena.overview',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'arena.2',
    priority: 5,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Compete features Test Wars, Olympiads, 1v1 Battles, and optional Coin Battles — open any event to check its fee and rules.',
    hi: 'प्रतियोगिता में टेस्ट वार, ओलंपियाड, 1v1 मुकाबले और वैकल्पिक कॉइन मुकाबले शामिल हैं — शुल्क व नियम देखने के लिए कोई इवेंट खोलें।',
  },
  {
    id: 'arena.2',
    route: '/arena',
    anchor: 'arena.tabs',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'arena.3',
    priority: 4,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Switch between Tournaments, 1v1 Battles, Coin Battles and League rankings using these tabs.',
    hi: 'इन टैब से टूर्नामेंट, 1v1 मुकाबले, कॉइन मुकाबले और लीग रैंकिंग के बीच बदलें।',
  },
  {
    id: 'arena.3',
    route: '/arena',
    anchor: 'arena.filters',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'arena.4',
    priority: 3,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Filter by Live, Upcoming or Past events and narrow by your target exam or Free vs Paid entry.',
    hi: 'लाइव, आगामी या पिछले इवेंट चुनें और अपनी परीक्षा या मुफ़्त/पेड शुल्क के अनुसार फ़िल्टर करें।',
  },
  {
    id: 'arena.4',
    route: '/arena',
    anchor: 'arena.overview',
    animation: 'Thinking',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'duels.1',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 1,
    en: 'Always review schedule deadlines, seat counts, negative marking, and eligibility rules on any contest page before registering.',
    hi: 'पंजीकरण से पहले किसी भी प्रतियोगिता पेज पर अंतिम तिथि, सीट संख्या, नेगेटिव मार्किंग और पात्रता नियम ज़रूर पढ़ें।',
  },
  {
    id: 'duels.1',
    route: '/arena',
    subTab: 'duels',
    continueTab: 'duels',
    continueAnchorId: 'duel.find',
    funnel: 'quiz_battle',
    anchor: 'duel.find',
    animation: 'Pointing_Right',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'coin.1',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 2,
    en: 'Here in 1v1 Battles, pick your exam and find a live Quiz Battle or challenge a friend by room code to climb ratings!',
    hi: 'यहाँ 1v1 क्विज़ बैटल में परीक्षा चुनकर लाइव मैच खेलें या कोड से दोस्त को चुनौती देकर रैंक बढ़ाएँ!',
  },
  {
    id: 'coin.1',
    route: '/arena',
    subTab: 'coin',
    continueTab: 'coin',
    continueAnchorId: 'coin.offers',
    funnel: 'coin_duel',
    anchor: 'coin.offers',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 1,
    en: 'Play Coin Duels to stake Coins in skill battles and win Coins — if your balance is short, tap Top Up right on any card!',
    hi: 'कौशल आधारित कॉइन ड्यूल खेलें और कॉइन जीतें — बैलेंस कम होने पर कार्ड से तुरंत टॉप-अप करें!',
  },
  // ── PRACTICE / STORE ───────────────────────────────────────────────────────
  {
    id: 'practice.1',
    route: '/store',
    anchor: 'store.overview',
    animation: 'Greetings',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'practice.2',
    priority: 4,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Welcome to Practice Store! Compare exam mock series, check your Coins on top-right, and bookmark favorites anytime.',
    hi: 'अभ्यास स्टोर में स्वागत है! परीक्षा मॉक सीरीज़ की तुलना करें, ऊपर दाएँ कॉइन बैलेंस देखें और पसंदीदा सहेजें।',
  },
  {
    id: 'practice.2',
    route: '/store',
    anchor: 'store.filters',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'practice.3',
    priority: 3,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Search by exam, subject, or PYQ — or tap Filters to narrow by Free, Within Balance, Difficulty, and Test Count.',
    hi: 'परीक्षा, विषय या PYQ से खोजें — या मुफ़्त, कॉइन बैलेंस व कठिनाई अनुसार फ़िल्टर करें।',
  },
  {
    id: 'practice.3',
    route: '/store',
    anchor: 'store.carousel',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'practice.4',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Swipe curated Store highlights here for verified exam bundles and active discount campaigns.',
    hi: 'यहाँ विशेष परीक्षा बंडल और सक्रिय छूट अभियानों के लिए कैरोसेल स्वाइप करें।',
  },
  {
    id: 'practice.4',
    route: '/store',
    anchor: 'store.exams',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'practice.5',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Shop directly by your target exam category — your preferred exam appears first.',
    hi: 'सीधे अपनी लक्षित परीक्षा श्रेणी चुनें — आपकी चुनी हुई परीक्षा सबसे पहले दिखती है।',
  },
  {
    id: 'practice.5',
    route: '/store',
    anchor: 'store.recommended',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'practice.6',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Recommended picks match your target exam and weak subjects. Try a free sample inside before unlocking!',
    hi: 'सुझाई गई सीरीज़ आपकी परीक्षा और कमज़ोर विषयों से मेल खाती हैं — अनलॉक करने से पहले मुफ़्त सैंपल आज़माएँ!',
  },
  {
    id: 'practice.6',
    route: '/store',
    anchor: 'store.offers',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'practice.7',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Check Best Offers & Within Your Balance deals to unlock full mock series while saving Coins.',
    hi: 'कॉइन बचाने के लिए सर्वश्रेष्ठ ऑफ़र और आपके कॉइन बैलेंस वाले विकल्प देखें।',
  },
  {
    id: 'practice.7',
    route: '/store',
    anchor: 'store.recent',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'practice.8',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Quickly return to your 10 most recently viewed or bookmarked test series right here in one horizontal strip.',
    hi: 'यहाँ अपनी 10 हाल ही में देखी गई या सहेजी गई टेस्ट सीरीज़ पर तुरंत वापस आएँ।',
  },
  {
    id: 'practice.8',
    route: '/store',
    anchor: 'nav.arena',
    animation: 'Pointing_Right',
    trigger: 'manual',
    completion: 'acknowledge',
    continueRoute: '/arena',
    continueAnchorId: 'arena.overview',
    funnel: 'contest',
    next: 'arena.1',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 2,
    en: 'Ready to test your preparation under live clock pressure? Let’s continue into Compete for Contests and Coin Duels!',
    hi: 'लाइव टाइमर में अपनी तैयारी परखने के लिए तैयार? चलिए प्रतियोगिता व कॉइन ड्यूल अखाड़े में आगे बढ़ते हैं!',
  },
  // ── WALLET ─────────────────────────────────────────────────────────────────
  {
    id: 'wallet.1',
    route: '/wallet',
    anchor: 'wallet.balance',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'wallet.2',
    priority: 4,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Your Wallet tracks Purchased Coins (for joining paid contests & series) and Earned Coins (from wins & referrals — redeemable!).',
    hi: 'वॉलेट में खरीदे कॉइन (पेड प्रतियोगिताओं के लिए) और अर्जित कॉइन (इनाम व निकासी के लिए) अलग दिखते हैं।',
  },
  {
    id: 'wallet.2',
    route: '/wallet',
    anchor: 'wallet.actions',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'wallet.3',
    priority: 3,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Tap Top up to add Coins in seconds for paid contests & Coin Battles, or open Rewards to claim vouchers & payouts!',
    hi: 'पेड प्रतियोगिता और कॉइन मुकाबलों के लिए तुरंत टॉप-अप करें, या इनाम स्टोर से पुरस्कार व निकासी चुनें!',
  },
  {
    id: 'wallet.3',
    route: '/wallet',
    anchor: 'wallet.referral',
    animation: 'Thinking',
    trigger: 'manual',
    completion: 'acknowledge',
    continueRoute: '/wallet/referral',
    continueAnchorId: 'referral.overview',
    funnel: 'referral',
    next: 'referral.1',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 2,
    en: 'Refer & Earn turns invites into Coins & tiered rewards. Continue next to grab your invite link!',
    hi: 'रेफ़र और कमाएँ से आमंत्रण कॉइन व इनाम में बदलते हैं। अपना आमंत्रण लिंक पाने के लिए आगे बढ़ें!',
  },
  // ── PROFILE ────────────────────────────────────────────────────────────────
  {
    id: 'profile.1',
    route: '/profile',
    anchor: 'profile.overview',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'profile.2',
    priority: 3,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Track your daily streak, XP and tests completed right at the top of your Profile.',
    hi: 'प्रोफ़ाइल के ऊपर अपनी स्ट्रीक, XP और पूरे टेस्ट एक नज़र में देखें।',
  },
  {
    id: 'profile.2',
    route: '/profile',
    anchor: 'profile.analytics',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'profile.3',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Open Analysis, Coin Wallet, Refer & Earn or past Orders from your Progress shortcuts here.',
    hi: 'प्रगति अनुभाग से विश्लेषण, कॉइन वॉलेट, रेफ़रल और ऑर्डर रसीदें खोलें।',
  },
  {
    id: 'profile.3',
    route: '/profile',
    anchor: 'profile.language',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Switch between English and Hindi anytime, and both your interface and I will update immediately.',
    hi: 'कभी भी अंग्रेज़ी और हिन्दी के बीच बदलें — ऐप और मेरी भाषा तुरंत बदल जाएगी।',
  },
  // ── MY TESTS ───────────────────────────────────────────────────────────────
  {
    id: 'tests.1',
    route: '/tests',
    anchor: 'tests.tabs',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'tests.2',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Switch tabs between your Registered Contests, Unlocked Series and Past Test Scores.',
    hi: 'पंजीकृत टूर्नामेंट, अनलॉक सीरीज़ और पिछले स्कोर के बीच टैब बदलें।',
  },
  {
    id: 'tests.2',
    route: '/tests',
    anchor: 'nav.arena',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Don’t see a live event yet? Tap Compete in the navigation bar to join upcoming tournaments and battles!',
    hi: 'कोई लाइव इवेंट नहीं दिख रहा? नई प्रतियोगिताओं और मुकाबलों के लिए नेविगेशन में प्रतियोगिता दबाएँ!',
  },
  // ── TOURNAMENT DETAIL & RESULTS ────────────────────────────────────────────
  {
    id: 'contest.1',
    route: '/tournament/:slug',
    anchor: 'contest.hero',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'contest.2',
    priority: 3,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Check the countdown, question count, duration and remaining seats for this contest right here.',
    hi: 'यहाँ प्रतियोगिता का काउंटडाउन, प्रश्न संख्या, समय और बची सीटें देखें।',
  },
  {
    id: 'contest.2',
    route: '/tournament/:slug',
    anchor: 'contest.prizes',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'contest.3',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Review the Prize Table, entry fee, eligibility and scoring rules below so you play with confidence.',
    hi: 'विश्वास के साथ खेलने के लिए इनाम तालिका, शुल्क, पात्रता और अंक नियम नीचे देखें।',
  },
  {
    id: 'contest.3',
    route: '/tournament/:slug',
    anchor: 'contest.action',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Ready to enter? Tap Register at the bottom — if your Coin balance is short, you can top up in one tap!',
    hi: 'शामिल होने के लिए तैयार? नीचे पंजीकरण दबाएँ — कॉइन कम होने पर तुरंत टॉप-अप भी कर सकते हैं!',
  },
  {
    id: 'ranking.1',
    route: '/tournament/:slug/results',
    anchor: 'ranking.overview',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: '',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Review your rank, percentile, reward status (Eligible, Approved, Paid) and full solution review here.',
    hi: 'अपनी रैंक, पर्सेंटाइल, इनाम स्थिति और पूरा समाधान विवरण यहाँ देखें।',
  },
  // ── SERIES DETAIL ──────────────────────────────────────────────────────────
  {
    id: 'series.1',
    route: '/series/:slug',
    anchor: 'series.hero',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'series.2',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'See how many mock tests, validity days and highlights are included in this test series.',
    hi: 'इस टेस्ट सीरीज़ में शामिल मॉक टेस्ट, वैधता और विशेषताएँ यहाँ देखें।',
  },
  {
    id: 'series.2',
    route: '/series/:slug',
    anchor: 'series.tests',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'series.3',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Try any free preview paper first, or apply a coupon code and unlock with Coins to access every mock.',
    hi: 'पहले मुफ़्त झलक पेपर आज़माएँ, या कूपन लगाकर कॉइन से पूरी सीरीज़ अनलॉक करें।',
  },
  {
    id: 'series.3',
    route: '/series/:slug',
    anchor: 'series.purchase',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Review the Coin breakdown before confirming — you unlock every full mock, bilingual solution, and accuracy breakdown immediately!',
    hi: 'पुष्टि से पहले कॉइन विवरण देखें — अनलॉक करते ही सभी फुल मॉक, समाधान और सटीकता विश्लेषण तुरंत खुल जाते हैं!',
  },
  // ── RESULT & ANALYSIS & MISTAKES ───────────────────────────────────────────
  {
    id: 'results.1',
    route: '/result/:attemptId',
    anchor: 'results.score',
    animation: 'Celebration',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'results.2',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Great effort finishing this test! Check your score, accuracy, time taken and section breakdown here.',
    hi: 'टेस्ट पूरा करने के लिए शाबाश! यहाँ अपना स्कोर, सटीकता, समय और सेक्शन विवरण देखें।',
  },
  {
    id: 'results.2',
    route: '/result/:attemptId',
    anchor: 'results.review',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    continueRoute: '/analysis',
    continueAnchorId: 'analysis.summary',
    funnel: 'practice',
    next: 'analysis.1',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 2,
    en: 'Inspect explanations for missed questions below — next, let’s inspect your subject accuracy trends in Analysis.',
    hi: 'नीचे गलत प्रश्नों के समाधान पढ़ें — आगे विश्लेषण में अपनी विषयवार सटीकता देखें।',
  },
  {
    id: 'analysis.1',
    route: '/analysis',
    anchor: 'analysis.summary',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'analysis.2',
    priority: 3,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Your real test analytics sit here — track tests taken, average accuracy and jump into Fix Mistakes.',
    hi: 'यहाँ आपका वास्तविक प्रदर्शन डेटा है — औसत सटीकता देखें और गलतियाँ सुधारें खोलें।',
  },
  {
    id: 'analysis.2',
    route: '/analysis',
    anchor: 'analysis.subjects',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'analysis.3',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Spot strong (green) and weak (amber/red) subjects using your actual submission history.',
    hi: 'अपने वास्तविक टेस्ट इतिहास से अपने मजबूत और कमजोर विषय पहचानें।',
  },
  {
    id: 'analysis.3',
    route: '/analysis',
    anchor: 'analysis.trend',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    continueRoute: '/mistakes',
    continueAnchorId: 'mistakes.overview',
    funnel: 'practice',
    next: 'mistakes.1',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 2,
    en: 'Watch your accuracy trend improve across attempts — next, let’s open Fix Mistakes to turn weak spots into strength.',
    hi: 'अपनी सटीकता प्रगति देखें — आगे कमज़ोरियों को सुधारने के लिए गलतियाँ सुधारें खोलते हैं।',
  },
];

const singleStepPages: [string, string, string, string, string][] = [
  ['/mistakes', 'mistakes', 'mistakes.overview', 'Study solutions for questions you missed so you won’t lose marks next time.', 'अगली बार अंक न कटें, इसके लिए गलत हुए प्रश्नों के समाधान समझें।'],
  ['/settings', 'settings', 'settings.overview', 'Switch app language, customize your daily study goal, or adjust companion privacy settings.', 'ऐप भाषा बदलें, दैनिक लक्ष्य तय करें या साथी गोपनीयता सेटिंग बदलें।'],
  ['/notifications', 'notifications', 'notifications.overview', 'Read contest alerts, duel invitations and reward updates, or filter by category.', 'प्रतियोगिता अलर्ट, मुकाबले व इनाम अपडेट पढ़ें या श्रेणी चुनें।'],
  ['/notification-settings', 'notification-settings', 'notification-settings.overview', 'Choose which alert categories can notify you.', 'तय करें कि आप किन श्रेणियों के अलर्ट पाना चाहते हैं।'],
  ['/wallet/redemptions', 'redemptions', 'redemptions.overview', 'Track every reward or UPI payout status and copy claimed voucher codes here.', 'हर पुरस्कार या UPI निकासी की स्थिति देखें और वाउचर कोड कॉपी करें।'],
  ['/wallet/rewards', 'rewards', 'rewards.overview', 'Redeem Earned Coins for vouchers, goodies or UPI payouts when eligible.', 'पात्र होने पर अर्जित कॉइन से वाउचर, इनाम या UPI निकासी चुनें।'],
  ['/wallet/referral', 'referral', 'referral.overview', 'Review current referral terms and eligibility before sharing your invite code.', 'अपना कोड साझा करने से पहले रेफ़रल की लागू शर्तें और पात्रता देखें।'],
  ['/wallet/guide', 'coins', 'coins.title', 'Understand Purchased vs Earned Coins, top-ups, contests and safe withdrawal rules here.', 'खरीदे बनाम अर्जित कॉइन, टॉप-अप और निकासी के नियम यहाँ समझें।'],
  ['/wallet/topup', 'topup', 'wallet.topup.overview', 'Compare pack values, Coins added, and eligibility notes before proceeding to payment.', 'भुगतान से पहले पैक मूल्य, जुड़ने वाले कॉइन और पात्रता सूचना जाँचें।'],
  ['/wallet/reward/:id', 'reward-detail', 'reward.overview', 'Check required Earned Coins, stock, and delivery/payout rules before confirming.', 'पुष्टि से पहले आवश्यक अर्जित कॉइन, स्टॉक और नियम जाँचें।'],
  ['/orders', 'orders', 'orders.overview', 'Review every coin top-up and series receipt or open support on an order.', 'हर कॉइन टॉप-अप व सीरीज़ की रसीद देखें या सहायता पाएँ।'],
  ['/orders/:id', 'order-detail', 'order.overview', 'Check this order receipt status or raise a support request if a payment stayed pending.', 'इस ऑर्डर की स्थिति देखें या भुगतान अटकने पर सहायता अनुरोध भेजें।'],
  ['/support', 'support', 'support.faqs', 'Browse FAQs, check existing tickets or raise a new support issue anytime.', 'अक्सर पूछे जाने वाले प्रश्न पढ़ें, पुराने टिकट देखें या नया अनुरोध भेजें।'],
  ['/support/new', 'support-new', 'support-new.overview', 'Share clear details and any receipt ID; never share passwords.', 'समस्या का स्पष्ट विवरण लिखें; पासवर्ड कभी साझा न करें।'],
  ['/support/:id', 'support-ticket', 'support-ticket.overview', 'Follow replies from our support team and write back here.', 'सहायता टीम के उत्तर देखें और यहीं से जवाब लिखें।'],
  ['/privacy', 'privacy', 'privacy.overview', 'Download your Testwise data or submit an account deletion request safely.', 'अपना Testwise डेटा डाउनलोड करें या खाता हटाने का अनुरोध भेजें।'],
  ['/onboarding', 'onboarding', 'onboarding.overview', 'Choose your study focus, exam target and optional invite code to personalize Testwise.', 'अपनी पढ़ाई, परीक्षा लक्ष्य और इनवाइट कोड चुनकर Testwise सेट करें।'],
  ['/join', 'join', 'join.overview', 'Review the invite details and claim your referral link during sign-up or in Wallet.', 'निमंत्रण विवरण देखें और साइन-अप या वॉलेट में रेफ़रल जोड़ें।'],
];

for (const [route, id, anchor, en, hi] of singleStepPages) {
  tutorials.push({
    id: `${id}.1`,
    route,
    anchor,
    en,
    hi,
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 1,
  });
}

export const PET_DEFAULT_CONFIG: PetConfig = {
  promotionsEnabled: false,
  enabled: true,
  name: 'Twi',
  assetVersion: 1,
  speed: 1,
  greetingHours: 24,
  greetingDelayMs: 1400,
  alwaysGreetOnOpen: true,
  cooldownSeconds: 180,
  maxAppearances: 3,
  maxUnsolicitedPerSession: 2,
  minSecondsBetweenUnsolicited: 90,
  maxPromotionsPerDay: 2,
  maxPromotionsPerSession: 1,
  quietAfterDismissals: 2,
  idleSeconds: 18,
  dock: 'right',
  rolloutPercent: 100,
  experiment: 'companion-v1',
  celebrate: true,
  recommendations: true,
  peekingEnabled: true,
  peekZones: [...PET_PEEK_ZONES],
  idlePeekSeconds: 90,
  peekProbability: 0.35,
  autonomyEnabled: true,
  notificationsEnabled: true,
  scrollSuggestionsEnabled: true,
  supportEnabled: true,
  safeZones: ['dock', 'upper-right', 'middle-right', 'lower-right', 'middle-left', 'upper-left'],
  customStrings: petCustomStringsSchema.parse({}),
  knowledge: PET_DEFAULT_KNOWLEDGE,
  eventRules: PET_DEFAULT_EVENT_RULES,
  campaigns: [],
  tutorials,
  // ===== NEW INTELLIGENCE SYSTEM CONFIG =====
  // Message template system (admin-controlled)
  messageTemplates: [],
  // Psychological profiling
  psychologyProfiling: {
    enabled: false,
    traits: ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'competitiveness', 'lossAversion', 'instantGratification'] as const,
    segmentDefinitions: [],
    updateIntervalHours: 24,
  },
  // Revenue optimization campaigns
  revenueCampaigns: [],
  // A/B Testing framework
  experiments: [],
  // Behavioral rules engine
  behaviorRules: [],
  // Collective learning configuration
  collectiveLearning: {
    enabled: false,
    modelVersion: 0,
    retrainIntervalHours: 168, // weekly
    minSamplesForUpdate: 1000,
    explorationRate: 0.1, // ε-greedy
    featureFlags: {
      onDeviceInference: false,
      federatedLearning: false,
      realTimePersonalization: true,
    },
  },
  // Analytics configuration
  analytics: {
    enabled: true,
    eventBatchSize: 50,
    flushIntervalSeconds: 30,
    piiHashing: true,
    consentRequired: true,
  },
  // Revenue optimization parameters
  revenueOptimization: {
    enabled: false,
    topup: {
      enabled: true,
      minShortfallCoins: 50,
      urgencyThresholdMinutes: 60,
      socialProofEnabled: true,
      packRecommendationStrategy: 'ml_optimized' as 'ml_optimized' | 'highest_value' | 'cheapest' | 'most_popular',
    },
    contests: {
      enabled: true,
      winProbabilityThreshold: 0.35,
      freeEntryPriority: true,
      formatPreferenceWeight: 0.3,
      skillMatchWeight: 0.5,
    },
    duels: {
      enabled: true,
      ratingBandWidth: 100,
      quickMatchPreference: true,
      coinBattlePromotion: true,
    },
    series: {
      enabled: true,
      freePreviewHook: true,
      contentGapThreshold: 0.25,
      priceAnchorStrategy: 'value_based' as 'value_based' | 'discount' | 'premium',
    },
    referrals: {
      enabled: true,
      viralCoefficientTarget: 1.2,
      incentiveClarity: true,
      sharingEase: true,
      milestoneRewards: true,
    },
  },
  arbitration: petArbitrationConfigSchema.parse({}),
  assetConfig: petAssetConfigSchema.parse({}),
};
