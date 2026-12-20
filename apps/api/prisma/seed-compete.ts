/* Idempotent Compete Hub seed script. Safe to re-run against any seeded database. */
import { PrismaClient } from '@prisma/client';

try {
  process.loadEnvFile('.env');
} catch {
  /* env provided externally */
}

const prisma = new PrismaClient();

function istDateKey(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

function isoWeekKey(now = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Refusing to run development seed-compete in production (set ALLOW_PROD_SEED=true only if intentional).');
  }
  const admin = await prisma.adminUser.findFirst({ orderBy: { createdAt: 'asc' } });
  const ssc = await prisma.exam.findFirst({ where: { slug: 'ssc-cgl' } });
  const quant = await prisma.subject.findFirst({
    where: { slug: { in: ['quantitative-aptitude', 'mathematics'] } },
    orderBy: { nameEn: 'asc' },
  });
  const anySubject = quant ?? (await prisma.subject.findFirst({ orderBy: { nameEn: 'asc' } }));

  // 1. Active Monthly Compete Season
  const now = new Date();
  const seasonStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
  const seasonEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0));
  const seasonSlug = `season-${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

  const season = await prisma.competeSeason.upsert({
    where: { slug: seasonSlug },
    create: {
      slug: seasonSlug,
      nameEn: `${now.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })} Championship Season`,
      nameHi: 'मासिक चैंपियनशिप सीज़न',
      startsAt: seasonStart,
      endsAt: seasonEnd,
      active: true,
      rewardsConfig: { passCoins: 199, top10TitleEn: 'Season Master', certificateEnabled: true },
      createdById: admin?.id ?? null,
    },
    update: {
      active: true,
      endsAt: seasonEnd,
    },
  });

  // 2. Today's Daily Challenge
  const todayKey = istDateKey(now);
  await prisma.dailyChallenge.upsert({
    where: { dateKey: todayKey },
    create: {
      dateKey: todayKey,
      titleEn: anySubject ? `Daily ${anySubject.nameEn} Sprint` : 'Daily Mixed Battle Sprint',
      titleHi: anySubject?.nameHi ? `दैनिक ${anySubject.nameHi} स्प्रिंट` : 'दैनिक मिक्स्ड बैटल स्प्रिंट',
      descriptionEn: 'Complete 3 ranked or practice battles today with accuracy and earn bonus XP.',
      descriptionHi: 'आज 3 बैटल पूरे करें और बोनस XP प्राप्त करें।',
      examId: ssc?.id ?? null,
      subjectId: anySubject?.id ?? null,
      targetCount: 3,
      metric: 'MATCHES_PLAYED',
      minAccuracy: 40,
      xpReward: 40,
      badgeLabelEn: 'Daily Contender',
      badgeLabelHi: 'दैनिक प्रतियोगी',
      active: true,
      createdById: admin?.id ?? null,
    },
    update: { active: true },
  });

  // 3. Sponsors & Sponsored Test War attachment
  const sponsorMain = await prisma.sponsor.upsert({
    where: { slug: 'testwise-scholars' },
    create: {
      slug: 'testwise-scholars',
      name: 'Testwise Scholars Guild',
      websiteUrl: 'https://testwise.duckdns.org',
      contactEmail: 'sponsors@testwise.local',
      budgetPaise: 500_000,
      active: true,
    },
    update: { active: true },
  });

  await prisma.sponsor.upsert({
    where: { slug: 'olympiad-council' },
    create: {
      slug: 'olympiad-council',
      name: 'National Academic Olympiad Partner',
      contactEmail: 'olympiad@testwise.local',
      budgetPaise: 1_000_000,
      active: true,
    },
    update: { active: true },
  });

  const sscWar = await prisma.tournament.findUnique({ where: { slug: 'ssc-cgl-weekend-war' } });
  if (sscWar) {
    await prisma.tournament.update({
      where: { id: sscWar.id },
      data: {
        status: 'SCHEDULED',
        fundingSource: 'SPONSOR',
        sponsorId: sponsorMain.id,
        seasonId: season.id,
        eventCategory: 'WEEKLY_CHAMPIONSHIP',
        examId: ssc?.id ?? sscWar.examId,
        subjectId: anySubject?.id ?? sscWar.subjectId,
        registrationOpensAt: new Date(now.getTime() - 3600_000),
        registrationClosesAt: new Date(now.getTime() + 2 * 86_400_000 - 600_000),
        startsAt: new Date(now.getTime() + 2 * 86_400_000),
        endsAt: new Date(now.getTime() + 2 * 86_400_000 + 3600_000),
      },
    });
  }

  const olympiadWar = await prisma.tournament.findUnique({ where: { slug: 'class-10-maths-olympiad' } });
  if (olympiadWar) {
    await prisma.tournament.update({
      where: { id: olympiadWar.id },
      data: {
        status: 'SCHEDULED',
        fundingSource: 'SPONSOR',
        sponsorId: sponsorMain.id,
        seasonId: season.id,
        eventCategory: 'MONTHLY_OLYMPIAD',
        registrationOpensAt: new Date(now.getTime() - 3600_000),
        registrationClosesAt: new Date(now.getTime() + 5 * 86_400_000 - 600_000),
        startsAt: new Date(now.getTime() + 5 * 86_400_000),
        endsAt: new Date(now.getTime() + 5 * 86_400_000 + 3600_000),
      },
    });
  }

  // 4. Cosmetics Catalog
  const cosmetics = [
    {
      slug: 'frame-golden-laurel',
      category: 'FRAME' as const,
      titleEn: 'Golden Laurel Frame',
      titleHi: 'गोल्डन लॉरेल फ़्रेम',
      descriptionEn: 'Illuminated amber border displayed on your avatar across leaderboards & battles.',
      descriptionHi: 'लीडरबोर्ड और बैटल में अवतार पर गोल्डन बॉर्डर।',
      previewColor: '#F59E0B',
      assetKey: 'frame_golden_laurel',
      coinPrice: 120,
      isSeasonPass: false,
      sortOrder: 1,
    },
    {
      slug: 'frame-cobalt-elite',
      category: 'FRAME' as const,
      titleEn: 'Cobalt Division Frame',
      titleHi: 'कोबाल्ट डिवीज़न फ़्रेम',
      descriptionEn: 'Clean electric blue frame for ranked competitors.',
      descriptionHi: 'रैंक्ड प्रतियोगियों के लिए कोबाल्ट फ़्रेम।',
      previewColor: '#3B82F6',
      assetKey: 'frame_cobalt_elite',
      coinPrice: 80,
      isSeasonPass: false,
      sortOrder: 2,
    },
    {
      slug: 'title-speed-scholar',
      category: 'TITLE' as const,
      titleEn: 'Accuracy Ace',
      titleHi: 'सटीक विजेता',
      descriptionEn: 'Profile title celebrating high battle accuracy.',
      descriptionHi: 'उच्च सटीकता दर्शाने वाला शीर्षक।',
      previewColor: '#10B981',
      assetKey: 'title_accuracy_ace',
      coinPrice: 100,
      isSeasonPass: false,
      sortOrder: 3,
    },
    {
      slug: 'twi-hoodie-royal',
      category: 'TWI_COSTUME' as const,
      titleEn: 'Twi Championship Hoodie',
      titleHi: 'ट्वी चैंपियनशिप हुडी',
      descriptionEn: 'Exclusive Season Pass cosmetic theme for Twi.',
      descriptionHi: 'सीज़न पास के साथ विशेष ट्वी थीम।',
      previewColor: '#8B5CF6',
      assetKey: 'twi_championship_hoodie',
      coinPrice: 199,
      seasonId: season.id,
      isSeasonPass: true,
      sortOrder: 4,
    },
  ];
  for (const c of cosmetics) {
    await prisma.cosmeticItem.upsert({
      where: { slug: c.slug },
      create: { ...c, active: true },
      update: { ...c, active: true },
    });
  }

  // 5. Jurisdiction Legal Policy Versions (approved baseline)
  const policies = [
    {
      jurisdiction: 'IN',
      policyKey: 'PAID_ENTRY_COMPLIANCE',
      version: 1,
      status: 'APPROVED' as const,
      titleEn: 'India Skill-Based Competition & Stake Policy',
      titleHi: 'भारत कौशल-आधारित प्रतियोगिता नीति',
      summaryEn: 'Free Quiz Battles open age 13+; coin Stake Duels require adult eligibility and server escrow verification.',
      summaryHi: 'निःशुल्क क्विज़ बैटल 13+ आयु के लिए; स्टेक ड्यूल वयस्क सत्यापन व एस्क्रो के अधीन।',
      rules: {
        quizBattleAllowed: true,
        stakeDuelAllowed: true,
        tournamentsAllowed: true,
        minAgeQuizBattle: 13,
        minAgeStakeDuel: 18,
        minorsAllowedStake: false,
      },
    },
    {
      jurisdiction: 'IN-AP',
      policyKey: 'PAID_ENTRY_COMPLIANCE',
      version: 1,
      status: 'APPROVED' as const,
      titleEn: 'Andhra Pradesh Paid Stake Restriction',
      titleHi: 'आंध्र प्रदेश स्टेक प्रतिबंध',
      summaryEn: 'Paid stake duels are disabled in IN-AP under state regulation; free Quiz Battles and Test Wars remain enabled.',
      summaryHi: 'राज्य नियमों के तहत IN-AP में स्टेक ड्यूल बंद हैं; निःशुल्क क्विज़ बैटल उपलब्ध हैं।',
      rules: {
        quizBattleAllowed: true,
        stakeDuelAllowed: false,
        tournamentsAllowed: true,
        blockedReasonEn: 'Stake Duels are paused in Andhra Pradesh; enjoy free Quiz Battles & Test Wars!',
        blockedReasonHi: 'आंध्र प्रदेश में स्टेक ड्यूल बंद हैं; निःशुल्क क्विज़ बैटल खेलें!',
      },
    },
    {
      jurisdiction: 'US',
      policyKey: 'ALL_COMPETE',
      version: 1,
      status: 'APPROVED' as const,
      titleEn: 'US Educational Competition & COPPA Guardrail',
      titleHi: 'US शैक्षिक प्रतियोगिता नीति',
      summaryEn: 'Free educational competitions for ages 13+; paid stake duels disabled unless expressly authorized.',
      summaryHi: '13+ छात्रों के लिए निःशुल्क शैक्षिक प्रतियोगिताएँ।',
      rules: {
        quizBattleAllowed: true,
        stakeDuelAllowed: false,
        tournamentsAllowed: true,
        minAgeQuizBattle: 13,
      },
    },
  ];
  for (const p of policies) {
    await prisma.legalPolicyVersion.upsert({
      where: {
        jurisdiction_policyKey_version: {
          jurisdiction: p.jurisdiction,
          policyKey: p.policyKey,
          version: p.version,
        },
      },
      create: {
        ...p,
        effectiveFrom: new Date(Date.now() - 86_400_000),
        createdById: admin?.id ?? null,
        approvedById: admin?.id ?? null,
        approvedAt: new Date(),
      },
      update: {
        status: p.status,
        rules: p.rules,
        emergencyDisabled: false,
        emergencyReason: null,
      },
    });
  }

  // 6. Enrich DuelOffers missing subject/difficulty metadata
  if (anySubject) {
    await prisma.duelOffer.updateMany({
      where: { subjectId: null },
      data: { subjectId: anySubject.id, difficulty: 'MEDIUM', language: 'EN' },
    });
  }

  // 7. Sample WeeklyTopicCrown if a human student & subject exist
  const topStudent = await prisma.user.findFirst({
    where: { deletedAt: null, status: 'ACTIVE', duelWins: { gte: 1 } },
    orderBy: { duelRating: 'desc' },
  });
  if (topStudent && anySubject) {
    const wk = isoWeekKey(now);
    await prisma.weeklyTopicCrown.upsert({
      where: { weekKey_subjectId: { weekKey: wk, subjectId: anySubject.id } },
      create: {
        weekKey: wk,
        subjectId: anySubject.id,
        userId: topStudent.id,
        matchesCount: Math.max(1, topStudent.duelWins + topStudent.duelLosses),
        winsCount: topStudent.duelWins,
        accuracy: 78.5,
        rating: topStudent.duelRating,
        titleEn: `${anySubject.nameEn} Crown`,
        titleHi: anySubject.nameHi ? `${anySubject.nameHi} ताज` : 'साप्ताहिक विषय ताज',
      },
      update: {},
    });
  }

  console.log(`Compete seed complete: season=${seasonSlug}, date=${todayKey}, policies=3, cosmetics=${cosmetics.length}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
