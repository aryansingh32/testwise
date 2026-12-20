-- Backfill newly introduced ecosystem HomeSection defaults idempotently without modifying existing Admin-configured rows.
INSERT INTO "HomeSection" (
  "key", "titleEn", "titleHi", "subtitleEn", "subtitleHi",
  "ctaLabelEn", "ctaLabelHi", "layoutVariant", "maxItems", "config", "enabled", "sortOrder"
) VALUES
  (
    'QUICK_ACTIONS',
    'Quick Actions',
    'त्वरित कार्य',
    NULL,
    NULL,
    NULL,
    NULL,
    'COMPACT',
    6,
    NULL,
    true,
    -2
  ),
  (
    'MY_BOOKINGS',
    'My Scheduled Arenas',
    'मेरे बुक किए गए मुकाबले',
    'Upcoming stake duel & contest bookings',
    'आपके आगामी स्टेक ड्यूल और प्रतियोगिताएं',
    'View Arena',
    'एरीना देखें',
    'CAROUSEL',
    5,
    NULL,
    true,
    -1
  ),
  (
    'MISTAKES_REMINDER',
    'Mistakes Notebook',
    'त्रुटि नोटबुक',
    'Revise wrong answers & export branded study PDFs',
    'गलत प्रश्नों का अभ्यास करें और अध्ययन PDF डाउनलोड करें',
    'Open Notebook',
    'नोटबुक खोलें',
    'COMPACT',
    4,
    NULL,
    true,
    5
  ),
  (
    'TEST_SERIES_SPOTLIGHT',
    'Featured Test Series',
    'प्रमुख टेस्ट सीरीज़',
    'Full mocks and sectional series curated for your exam goals',
    'आपकी परीक्षा तैयारी के लिए विशेषज्ञ मॉक टेस्ट सीरीज़',
    'Browse Store',
    'स्टोर देखें',
    'CAROUSEL',
    6,
    NULL,
    true,
    6
  ),
  (
    'STAKE_DUELS',
    'Stake Duels Arena',
    'स्टेक ड्यूल एरीना',
    'Head-to-head and squad coin challenges',
    '1v1 और टीम कॉइन मुकाबले',
    'Enter Arena',
    'एरीना खोलें',
    'CAROUSEL',
    6,
    NULL,
    true,
    7
  ),
  (
    'WALLET_HIGHLIGHT',
    'Coins & Rewards',
    'कॉइन और पुरस्कार',
    NULL,
    NULL,
    'Open Wallet',
    'वॉलेट खोलें',
    'COMPACT',
    3,
    NULL,
    true,
    8
  )
ON CONFLICT ("key") DO NOTHING;
