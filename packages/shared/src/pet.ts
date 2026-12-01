import { z } from 'zod';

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

export const PET_PEEK_ZONES = ['upper-right', 'middle-right', 'lower-right'] as const;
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
] as const;
export type PetMicroEventId = (typeof PET_MICRO_EVENT_IDS)[number];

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

export const petTutorialSchema = z.object({
  id: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  route: z.string().regex(/^\/[a-zA-Z0-9/_:-]*$/),
  anchor: z.string().regex(/^[a-z0-9_.-]{0,80}$/),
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
    summaryEn: 'Purchased Coins let you enter paid contests, Olympiads and Coin Battles for bigger prizes. Earned Coins come from winning, daily rewards and referrals — and can be redeemed for vouchers, prizes or UPI payouts.',
    summaryHi: 'खरीदे गए कॉइन से आप पेड प्रतियोगिता, ओलंपियाड और कॉइन मुकाबलों में भाग ले सकते हैं। जीते या रेफ़रल से कमाए कॉइन वाउचर, इनाम या UPI निकासी में बदलते हैं।',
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
    titleEn: 'Refer & Earn — Free Coins',
    titleHi: 'रेफ़र करें और मुफ़्त कॉइन कमाएँ',
    summaryEn: 'Review the active referral terms, qualifying actions and reward eligibility before sharing your invite code.',
    summaryHi: 'दोस्तों को आमंत्रित करने से पहले रेफ़रल कार्यक्रम की लागू शर्तें, सीमाएँ और इनाम की पात्रता देखें।',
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
    titleEn: 'Featured Contests & Special Offers',
    titleHi: 'विशेष प्रतियोगिताएँ और ऑफ़र',
    summaryEn: 'Watch the live event spotlight and banners for upcoming Olympiads, scholarship tests and prize tournaments before seats fill up.',
    summaryHi: 'सीटें भरने से पहले आने वाले ओलंपियाड, छात्रवृत्ति टेस्ट और इनामी टूर्नामेंट के लिए विशेष बैनर व इवेंट विज्ञापन देखें।',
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
    summaryEn: 'Browse exam test series, try free preview papers, check detailed solutions and train your accuracy before joining real-prize tournaments.',
    summaryHi: 'परीक्षा अनुसार टेस्ट सीरीज़ चुनें, मुफ़्त झलक पेपर आज़माएँ, और असली इनामी प्रतियोगिताओं से पहले अपनी गति और सटीकता बढ़ाएँ।',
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
    routes: ['/arena', '/duels', '/duels/challenge/:id', '/home'],
    anchor: 'arena.tabs',
    titleEn: '1v1 Battles & Coin Duels',
    titleHi: '1v1 और कॉइन मुकाबले',
    summaryEn: 'Play free Elo-rated 1v1 Battles, challenge a friend by invite code, or enter Coin Battles with coins to multiply your winnings cleanly.',
    summaryHi: 'मुफ़्त 1v1 ईएलओ मुकाबले खेलें, कोड से दोस्त को चुनौती दें, या कॉइन मुकाबलों में शामिल होकर ज़्यादा कॉइन जीतें।',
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
  { id: 'ad_promoted', enabled: true, priority: 19, cooldownSeconds: 900, animation: 'Pointing_Left', en: 'Special event: {{title}} — check details before seats fill!', hi: 'विशेष इवेंट: {{title}} — सीटें भरने से पहले अभी देखें!' },
  { id: 'coin_stage_intro', enabled: true, priority: 15, cooldownSeconds: 300, animation: 'Thinking', en: '{{message}}', hi: '{{message}}' },
  { id: 'referral_prompt', enabled: true, priority: 13, cooldownSeconds: 43200, animation: 'Pointing_Left', en: 'Explore referral terms before sharing code {{code}}.', hi: 'कोड {{code}} साझा करने से पहले रेफ़रल की शर्तें देखें।' },
  { id: 'topup_hint', enabled: true, priority: 21, cooldownSeconds: 1800, animation: 'Pointing_Left', en: 'Need {{shortfall}} more coins for {{title}}? Grab a quick top-up pack or invite friends!', hi: '{{title}} के लिए {{shortfall}} और कॉइन चाहिए? तुरंत टॉप-अप करें या दोस्त को रेफ़र करें!' },
  { id: 'duel_invite', enabled: true, priority: 17, cooldownSeconds: 1200, animation: 'Pointing_Right', en: 'Ready for a fast 1v1 Battle or Olympiad? Win XP and Coins!', hi: 'क्या तेज़ 1v1 मुकाबला या ओलंपियाड के लिए तैयार हैं? XP और कॉइन जीतें!' },
  { id: 'idle_practice_nudge', enabled: true, priority: 6, cooldownSeconds: 43200, animation: 'Corner_Peeking', en: 'Even a quick 5-minute mock builds your streak and rank!', hi: 'सिर्फ 5 मिनट का अभ्यास भी आपकी स्ट्रीक और रैंक मज़बूत करता है!' },
  { id: 'coin_shortfall_detected', enabled: true, priority: 34, cooldownSeconds: 15, animation: 'Thinking', en: 'You need {{shortfall}} more Coins for {{title}}.', hi: '{{title}} के लिए आपको {{shortfall}} और कॉइन चाहिए।' },
  { id: 'payment_failed', enabled: true, priority: 35, cooldownSeconds: 60, animation: 'Thinking', en: 'Your recent payment did not complete. Retry safely or ask support.', hi: 'आपका हालिया भुगतान पूरा नहीं हुआ। सुरक्षित पुनः प्रयास करें या सहायता लें।' },
  { id: 'checkout_resumed', enabled: true, priority: 26, cooldownSeconds: 600, animation: 'Pointing_Left', en: 'Your previous checkout is still pending. Ready to finish or cancel?', hi: 'आपका पिछला चेकआउट अभी बाकी है। क्या पूरा करना चाहेंगे?' },
  { id: 'payment_succeeded', enabled: true, priority: 33, cooldownSeconds: 30, animation: 'Celebration', en: 'Payment confirmed! Coins added to your wallet.', hi: 'भुगतान सफल रहा! कॉइन आपके वॉलेट में जुड़ गए हैं।' },
  { id: 'daily_reward_hint', enabled: true, priority: 20, cooldownSeconds: 21600, animation: 'Celebration', en: 'Your daily check-in reward ({{coins}} Coins) is ready to claim!', hi: 'आपका आज का दैनिक इनाम ({{coins}} कॉइन) लेने के लिए तैयार है!' },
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
    peekZones: z.array(z.enum(PET_PEEK_ZONES)).min(1).max(3).default([...PET_PEEK_ZONES]),
    idlePeekSeconds: z.number().int().min(30).max(1800).default(90),
    peekProbability: z.number().min(0).max(1).default(0.35),
    autonomyEnabled: z.boolean().default(true),
    notificationsEnabled: z.boolean().default(true),
    scrollSuggestionsEnabled: z.boolean().default(true),
    supportEnabled: z.boolean().default(true),
    safeZones: z
      .array(z.enum(['dock', 'upper-right', 'middle-right', 'lower-right', 'top-bell']))
      .min(1)
      .default(['dock', 'upper-right', 'middle-right', 'lower-right']),
    customStrings: petCustomStringsSchema.default(() => petCustomStringsSchema.parse({})),
    knowledge: z.array(petKnowledgeSchema).max(60).default(() => PET_DEFAULT_KNOWLEDGE),
    eventRules: z.array(petEventRuleSchema).max(50).default(() => PET_DEFAULT_EVENT_RULES),
    campaigns: z.array(petCampaignSchema).max(40).default([]),
    tutorials: z.array(petTutorialSchema).max(200),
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
  });

export type PetConfig = z.infer<typeof petConfigSchema>;
export type PetTutorial = z.infer<typeof petTutorialSchema>;

export const petPreferencesSchema = z.object({
  hidden: z.boolean(),
  paused: z.boolean(),
  reducedMotion: z.boolean(),
  muted: z.boolean(),
  promotionsDisabled: z.boolean().optional(),
});
export type PetPreferences = z.infer<typeof petPreferencesSchema>;
export const PET_DEFAULT_PREFERENCES: PetPreferences = { hidden: false, paused: false, reducedMotion: false, muted: true, promotionsDisabled: false };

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
  placement: 'HOME_CAROUSEL' | 'EVENT_AD';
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
  linkedPackId: string;
  linkedSeriesSlug: string;
  linkedTournamentSlug: string;
  couponCode: string;
  cooldownSeconds: number;
  maxImpressionsPerDay: number;
  maxImpressionsPerSession: number;
  hideAfterDismissals: number;
}

export interface PetContextDto {
  generatedAt: string;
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
    } | null;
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
    mistakesCount: number;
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
    featuredContests: PetContestSummary[];
  };
  duels: {
    enabled: boolean;
    paidEnabled: boolean;
    rating: number;
    tierName: string;
    tierNameHi: string;
    wins: number;
    streak: number;
    cheapestPaidOffer: {
      id: string;
      titleEn: string;
      titleHi: string | null;
      entryCoins: number;
      prizeCoins: number;
      questionCount: number;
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
    topUpEnabled: boolean;
    redemptionsEnabled: boolean;
    upiPayoutsEnabled: boolean;
    coinValuePaise: number;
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
    } | null;
    ownedSeriesIds: string[];
    recommendedSeries: {
      id: string;
      slug: string;
      titleEn: string;
      titleHi: string | null;
      pricePaise: number;
      mrpPaise: number | null;
      priceCoins: number;
      mrpCoins: number | null;
      freeTestCount: number;
      totalTests: number;
      examNameEn: string | null;
      examNameHi: string | null;
    }[];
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
  };
  dailyRewards?: {
    enabled: boolean;
    streakCount: number;
    dailyClaimable: boolean;
    nextDailyCoins: number;
    claimableMissionsCount: number;
  };
  rewardedAds?: {
    available: boolean;
    provider: string | null;
    dailyRemaining: number;
    dailyCap: number;
    cooldownRemainingSeconds: number;
    rewardCoins: number;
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
    campaigns: PetCampaignSummary[];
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
  return /^\/(exam|duels\/play|wallet\/(topup|reward)|orders\/[^/]+)(\/|$)/.test(route);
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
    next: 'home.compete',
    priority: 7,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    version: 1,
    en: 'Start sharpening your speed with Practice tests, or tap here once to explore test series.',
    hi: 'अभ्यास टेस्ट से तैयारी तेज़ करें — आगे बढ़ने के लिए यहाँ टैप करें।',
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
    en: 'Ready to win rewards? Try 1v1 Battles and Live Contests right here — challenge students nationwide and win coins!',
    hi: 'इनाम जीतने के लिए तैयार हैं? 1v1 मुकाबले और लाइव प्रतियोगिता में देशभर के छात्रों को चुनौती दें और कॉइन जीतें!',
  },
  {
    id: 'home.nav_arena',
    route: '/home',
    anchor: 'nav.arena',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 5,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Tap Compete on the navigation bar anytime for Tournaments, Olympiads, 1v1 Battles, Coin Battles and Leagues!',
    hi: 'टूर्नामेंट, ओलंपियाड, 1v1 मुकाबले, कॉइन बैटल और लीग के लिए नेविगेशन बार में प्रतियोगिता दबाएँ!',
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
    en: 'Welcome to Compete! Join Live Test Wars & Olympiads, play 1v1 Battles or enter Coin Battles to win real Coin prizes.',
    hi: 'प्रतियोगिता में स्वागत है! लाइव टेस्ट वार, ओलंपियाड, 1v1 और कॉइन मुकाबलों में भाग लेकर कॉइन इनाम जीतें।',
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
    anchor: 'nav.store',
    animation: 'Thinking',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Pro tip: Always read rules & timing before joining. Need more coins for paid contests? Top up in Wallet or refer friends!',
    hi: 'सुझाव: जुड़ने से पहले नियम और समय ज़रूर पढ़ें। पेड प्रतियोगिता के लिए कॉइन कम हैं? वॉलेट में टॉप-अप करें या दोस्त को रेफ़र करें!',
  },
  // ── PRACTICE / STORE ───────────────────────────────────────────────────────
  {
    id: 'practice.1',
    route: '/store',
    anchor: 'store.overview',
    animation: 'Pointing_Left',
    trigger: 'visit',
    completion: 'acknowledge',
    next: 'practice.2',
    priority: 3,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Filter by exam, search any topic test series, and try a free preview test before unlocking a full pack.',
    hi: 'परीक्षा अनुसार फ़िल्टर करें, कोई भी टेस्ट सीरीज़ खोजें और पूरा पैक चुनने से पहले मुफ़्त झलक टेस्ट आज़माएँ।',
  },
  {
    id: 'practice.2',
    route: '/store',
    anchor: 'store.filters',
    animation: 'Pointing_Left',
    trigger: 'manual',
    completion: 'acknowledge',
    next: 'practice.3',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Use quick price filters (Free, Under ₹99, Top rated) to match your study plan — top up Coins anytime if you want paid series.',
    hi: 'अपनी ज़रूरत अनुसार शुल्क फ़िल्टर चुनें — पेड सीरीज़ के लिए कभी भी कॉइन टॉप-अप कर सकते हैं।',
  },
  {
    id: 'practice.3',
    route: '/store',
    anchor: 'nav.arena',
    animation: 'Pointing_Right',
    trigger: 'manual',
    completion: 'acknowledge',
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'After completing practice mocks, head over to Compete in the nav bar to test your rank against other learners!',
    hi: 'अभ्यास के बाद अपनी रैंक परखने के लिए नेविगेशन बार से प्रतियोगिता अखाड़े में आएँ!',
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
    next: '',
    priority: 2,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Refer & Earn below explains the current referral program and its eligibility terms.',
    hi: 'दोस्तों को आमंत्रित करने से पहले रेफ़रल कार्यक्रम की लागू शर्तें, सीमाएँ और इनाम की पात्रता देखें।',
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
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Try any free preview paper first, or apply a coupon code and unlock with Coins to access every mock.',
    hi: 'पहले मुफ़्त झलक पेपर आज़माएँ, या कूपन लगाकर कॉइन से पूरी सीरीज़ अनलॉक करें।',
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
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Inspect explanations for every missed question below — then challenge someone in Compete to test your boost!',
    hi: 'नीचे हर प्रश्न का समाधान पढ़ें — फिर प्रतियोगिता अखाड़े में दूसरों को चुनौती दें!',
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
    next: '',
    priority: 1,
    minXp: 0,
    audience: 'ALL',
    enabled: true,
    en: 'Watch your accuracy trend climb test by test — once you hit 75%+, join prize tournaments and duels!',
    hi: 'हर टेस्ट के साथ अपनी प्रगति बढ़ते देखें — 75%+ होते ही इनामी प्रतियोगिताओं और मुकाबलों में भाग लें!',
  },
];

const singleStepPages: [string, string, string, string, string][] = [
  ['/duels', 'duels', '', 'Choose an exam, find a quick 1v1 match, or challenge a friend with an invite code.', 'अपनी परीक्षा चुनें, तेज़ 1v1 मैच खेलें या दोस्त को कोड से चुनौती दें।'],
  ['/duels/challenge/:id', 'challenge', '', 'Review challenge status and enter as soon as your friend joins.', 'चुनौती की स्थिति देखें और दोस्त के जुड़ते ही मुकाबला शुरू करें।'],
  ['/mistakes', 'mistakes', 'mistakes.overview', 'Study solutions for questions you missed so you won’t lose marks next time.', 'अगली बार अंक न कटें, इसके लिए गलत हुए प्रश्नों के समाधान समझें।'],
  ['/settings', 'settings', 'settings.overview', 'Switch app language anytime and customize your daily question goal.', 'कभी भी भाषा बदलें और अपना दैनिक प्रश्न लक्ष्य तय करें।'],
  ['/notifications', 'notifications', 'notifications.overview', 'Read contest alerts, duel invitations and reward updates, or filter by category.', 'प्रतियोगिता अलर्ट, मुकाबले व इनाम अपडेट पढ़ें या श्रेणी चुनें।'],
  ['/notification-settings', 'notification-settings', 'notification-settings.overview', 'Choose which alert categories can notify you.', 'तय करें कि आप किन श्रेणियों के अलर्ट पाना चाहते हैं।'],
  ['/wallet/redemptions', 'redemptions', 'redemptions.overview', 'Track every reward or UPI payout status and copy claimed voucher codes here.', 'हर पुरस्कार या UPI निकासी की स्थिति देखें और वाउचर कोड कॉपी करें।'],
  ['/wallet/rewards', 'rewards', 'rewards.overview', 'Redeem Earned Coins for vouchers, goodies or UPI payouts when eligible.', 'पात्र होने पर अर्जित कॉइन से वाउचर, इनाम या UPI निकासी चुनें।'],
  ['/wallet/referral', 'referral', 'referral.overview', 'Review current referral terms and eligibility before sharing your invite code.', 'अपना कोड साझा करने से पहले रेफ़रल की लागू शर्तें और पात्रता देखें।'],
  ['/wallet/guide', 'coins', 'coins.overview', 'Understand Purchased vs Earned Coins, top-ups, contests and safe withdrawal rules here.', 'खरीदे बनाम अर्जित कॉइन, टॉप-अप और निकासी के नियम यहाँ समझें।'],
  ['/orders', 'orders', 'orders.overview', 'Review every coin top-up and series receipt or open support on an order.', 'हर कॉइन टॉप-अप व सीरीज़ की रसीद देखें या सहायता पाएँ।'],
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
  safeZones: ['dock', 'upper-right', 'middle-right', 'lower-right'],
  customStrings: petCustomStringsSchema.parse({}),
  knowledge: PET_DEFAULT_KNOWLEDGE,
  eventRules: PET_DEFAULT_EVENT_RULES,
  campaigns: [],
  tutorials,
};
