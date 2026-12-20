import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function ensureQaStudent(email: string, displayName: string, targetEarnedCoins: number) {
  const passwordHash = await bcrypt.hash('QaAudit!2026Password', 10);
  const existing = await prisma.user.findUnique({ where: { email } });
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: {
          status: 'ACTIVE',
          onboardedAt: new Date(),
          audience: 'EXAM',
          dateOfBirth: new Date('1999-05-15'),
          guardianConsent: true,
        },
      })
    : await prisma.user.create({
        data: {
          email,
          displayName,
          passwordHash,
          status: 'ACTIVE',
          onboardedAt: new Date(),
          audience: 'EXAM',
          dateOfBirth: new Date('1999-05-15'),
          guardianConsent: true,
        },
      });

  const existingWallet = await prisma.wallet.findUnique({ where: { userId: user.id } });
  if (!existingWallet) {
    await prisma.$transaction(async (tx) => {
      await tx.wallet.create({
        data: {
          userId: user.id,
          earned: targetEarnedCoins,
          lifetimeEarned: targetEarnedCoins,
          purchased: 0,
          held: 0,
        },
      });
      await tx.walletTxn.create({
        data: {
          userId: user.id,
          type: 'ADMIN_CREDIT',
          purchasedDelta: 0,
          earnedDelta: targetEarnedCoins,
          heldDelta: 0,
          purchasedAfter: 0,
          earnedAfter: targetEarnedCoins,
          heldAfter: 0,
          memo: 'QA earned coin stake seed',
          idempotencyKey: `qa-seed:${user.id}:${targetEarnedCoins}`,
        },
      });
      await tx.ledgerEntry.createMany({
        data: [
          { txnId: `qa-seed:${user.id}`, account: 'PLATFORM_PROMO_EXPENSE', debitPaise: targetEarnedCoins * 10, creditPaise: 0, memo: 'QA earned coin stake seed' },
          { txnId: `qa-seed:${user.id}`, account: 'COIN_LIABILITY_EARNED', debitPaise: 0, creditPaise: targetEarnedCoins * 10, memo: 'QA earned coin stake seed' },
        ],
      });
    });
  } else if (existingWallet.earned < targetEarnedCoins) {
    const delta = targetEarnedCoins - existingWallet.earned;
    await prisma.$transaction(async (tx) => {
      const updated = await tx.wallet.update({
        where: { userId: user.id },
        data: { earned: { increment: delta }, lifetimeEarned: { increment: delta } },
      });
      await tx.walletTxn.create({
        data: {
          userId: user.id,
          type: 'ADMIN_CREDIT',
          purchasedDelta: 0,
          earnedDelta: delta,
          heldDelta: 0,
          purchasedAfter: updated.purchased,
          earnedAfter: updated.earned,
          heldAfter: updated.held,
          memo: 'QA top-up earned coins for stake verification',
          idempotencyKey: `qa-topup:${user.id}:${Date.now()}`,
        },
      });
      const gid = `qa-topup:${user.id}:${Date.now()}`;
      await tx.ledgerEntry.createMany({
        data: [
          { txnId: gid, account: 'PLATFORM_PROMO_EXPENSE', debitPaise: delta * 10, creditPaise: 0, memo: 'QA top-up earned coins for stake verification' },
          { txnId: gid, account: 'COIN_LIABILITY_EARNED', debitPaise: 0, creditPaise: delta * 10, memo: 'QA top-up earned coins for stake verification' },
        ],
      });
    });
  }
  return user;
}

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Refusing to run QA seed-stake-categories in production.');
  }
  const exams = await prisma.exam.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, take: 25 });
  const subjects = await prisma.subject.findMany({ take: 25 });

  const sscExam = exams.find((e) => /ssc|cgl/i.test(e.nameEn)) ?? exams[0] ?? null;
  const mathsSubj = subjects.find((s) => /math|quant|aptitude/i.test(s.nameEn)) ?? subjects[0] ?? null;
  const scienceSubj = subjects.find((s) => /sci|phy|chem|bio/i.test(s.nameEn)) ?? subjects[1] ?? subjects[0] ?? null;
  const reasonSubj = subjects.find((s) => /reason|general|gk/i.test(s.nameEn)) ?? subjects[2] ?? subjects[0] ?? null;

  const now = Date.now();
  const in30m = new Date(now + 30 * 60_000);
  const in90m = new Date(now + 90 * 60_000);
  const in25mReg = new Date(now + 25 * 60_000);

  // 1. Maths Basics (supports 1v1, 2v2, and 4v4 — headline prize shows 4v4 winning team prize = 360)
  const mathsCat = await prisma.duelCategory.upsert({
    where: { slug: 'maths-basics' },
    create: {
      slug: 'maths-basics',
      titleEn: 'Maths Basics',
      titleHi: 'गणित मूल बातें',
      descriptionEn: 'Fast quantitative arithmetic, percentage & speed sprints across solo and squad rooms.',
      descriptionHi: 'सोलो और टीम रूम में तेज़ अंकगणित और प्रतिशत मुकाबले।',
      icon: 'calculator',
      accentColor: '#F59E0B',
      sortOrder: 1,
      visible: true,
      featured: true,
      examId: sscExam?.id ?? null,
      subjectId: mathsSubj?.id ?? null,
      questionCount: 5,
      secondsPerQuestion: 20,
      matchDurationSec: 100,
      platformFeePercent: 10,
      rulesEn: 'Answer verified maths MCQs cleanly within 20s each. No external aids.',
      scoringRulesEn: 'Highest team accuracy and fastest solve time wins; exact ties refund 100% of entry coins.',
      cancellationPolicyEn:
        'Entry coins are locked in escrow upon confirmation and cannot be cancelled manually. Automatic 100% refund applies only on unmet match quorum, draw, or Admin cancellation.',
      minParticipationNoteEn:
        'At least 1 verified human per side at kickoff; open slots in practice-enabled rooms may fill automatically.',
    },
    update: {
      visible: true,
      featured: true,
      sortOrder: 1,
      cancellationPolicyEn:
        'Entry coins are locked in escrow upon confirmation and cannot be cancelled manually. Automatic 100% refund applies only on unmet match quorum, draw, or Admin cancellation.',
      examId: sscExam?.id ?? null,
      subjectId: mathsSubj?.id ?? null,
      questionCount: 5,
      secondsPerQuestion: 20,
      matchDurationSec: 100,
      platformFeePercent: 10,
    },
  });

  const existingMathsOffers = await prisma.duelOffer.count({ where: { categoryId: mathsCat.id } });
  if (existingMathsOffers === 0) {
    for (const cfg of [
      { title: 'Maths Basics · 1v1', teamSize: 1, entryCoins: 50, prizeCoins: 90, rooms: ['Morning Sprint #1', 'Quick Table #2', 'Noon Duet #3'] },
      { title: 'Maths Basics · 2v2', teamSize: 2, entryCoins: 50, prizeCoins: 180, rooms: ['Doubles Table A', 'Doubles Table B'] },
      { title: 'Maths Basics · 4v4', teamSize: 4, entryCoins: 50, prizeCoins: 360, rooms: ['4v4 Squad Arena A', '4v4 Squad Arena B'] },
    ]) {
      const offer = await prisma.duelOffer.create({
        data: {
          categoryId: mathsCat.id,
          titleEn: cfg.title,
          examId: sscExam?.id ?? null,
          subjectId: mathsSubj?.id ?? null,
          teamSize: cfg.teamSize,
          entryCoins: cfg.entryCoins,
          prizeCoins: cfg.prizeCoins,
          questionCount: 5,
          secondsPerQuestion: 20,
          startsAt: in30m,
          roomIntervalMinutes: 15,
          registrationCutoffMinutes: 2,
          teamRules: { allowedVacancies: 1, fillWithBots: false },
          status: 'LIVE',
          rulesEn: mathsCat.rulesEn,
        },
      });
      await prisma.duelRoom.createMany({
        data: cfg.rooms.map((rmTitle, idx) => ({
          offerId: offer.id,
          seq: idx + 1,
          title: rmTitle,
          teamSize: cfg.teamSize,
          entryCoins: offer.entryCoins,
          prizeCoins: offer.prizeCoins,
          startsAt: idx === 0 ? null : new Date(in30m.getTime() + (idx - 1) * 15 * 60_000),
        })),
      });
    }
  }

  // 2. Science Rooms (1v1 + 3v3 — NO 4v4 so fallback headline reward shows 3v3 winning team prize = 162)
  const scienceCat = await prisma.duelCategory.upsert({
    where: { slug: 'science-rooms' },
    create: {
      slug: 'science-rooms',
      titleEn: 'Science Rooms',
      titleHi: 'विज्ञान कक्ष',
      descriptionEn: 'Physics, Chemistry & Biology concept rooms for quick solo and 3v3 squad play.',
      descriptionHi: 'भौतिकी, रसायन और जीवविज्ञान के लिए 1v1 और 3v3 मुकाबले।',
      icon: 'flask',
      accentColor: '#3B82F6',
      sortOrder: 2,
      visible: true,
      featured: false,
      examId: sscExam?.id ?? null,
      subjectId: scienceSubj?.id ?? null,
      questionCount: 5,
      secondsPerQuestion: 20,
      matchDurationSec: 100,
      platformFeePercent: 10,
      rulesEn: 'Standard timed science duel. Do not refresh or leave during active match.',
      cancellationPolicyEn:
        'Entries are locked in escrow upon booking (no manual cancel). Automatic 100% refund occurs only if match quorum is unmet, exact tie, or cancelled by Admin.',
      minParticipationNoteEn: '1v1 needs 2 human entrants; 3v3 requires full 6-player roster or scheduled quorum.',
    },
    update: {
      visible: true,
      sortOrder: 2,
      cancellationPolicyEn:
        'Entries are locked in escrow upon booking (no manual cancel). Automatic 100% refund occurs only if match quorum is unmet, exact tie, or cancelled by Admin.',
    },
  });

  const existingSciOffers = await prisma.duelOffer.count({ where: { categoryId: scienceCat.id } });
  if (existingSciOffers === 0) {
    const off1 = await prisma.duelOffer.create({
      data: {
        categoryId: scienceCat.id,
        titleEn: 'Science Rooms · 1v1',
        examId: sscExam?.id ?? null,
        subjectId: scienceSubj?.id ?? null,
        teamSize: 1,
        entryCoins: 30,
        prizeCoins: 54,
        questionCount: 5,
        secondsPerQuestion: 20,
        startsAt: null,
        registrationCutoffMinutes: 2,
        status: 'LIVE',
      },
    });
    await prisma.duelRoom.createMany({
      data: [
        { offerId: off1.id, seq: 1, title: 'Lab Sprint #1', teamSize: 1, entryCoins: 30, prizeCoins: 54, startsAt: null },
        { offerId: off1.id, seq: 2, title: 'Lab Sprint #2', teamSize: 1, entryCoins: 30, prizeCoins: 54, startsAt: null },
      ],
    });

    const off3 = await prisma.duelOffer.create({
      data: {
        categoryId: scienceCat.id,
        titleEn: 'Science Rooms · 3v3',
        examId: sscExam?.id ?? null,
        subjectId: scienceSubj?.id ?? null,
        teamSize: 3,
        entryCoins: 30,
        prizeCoins: 162,
        questionCount: 5,
        secondsPerQuestion: 20,
        startsAt: in90m,
        registrationCutoffMinutes: 2,
        status: 'LIVE',
      },
    });
    await prisma.duelRoom.createMany({
      data: [
        { offerId: off3.id, seq: 1, title: 'Trio Room Alpha', teamSize: 3, entryCoins: 30, prizeCoins: 162, startsAt: in90m },
        { offerId: off3.id, seq: 2, title: 'Trio Room Beta', teamSize: 3, entryCoins: 30, prizeCoins: 162, startsAt: new Date(in90m.getTime() + 30 * 60_000) },
      ],
    });
  }

  // 3. SSC CGL Rooms (higher-tier 2v2 + 4v4 + upcoming registration window)
  const cglCat = await prisma.duelCategory.upsert({
    where: { slug: 'ssc-cgl-rooms' },
    create: {
      slug: 'ssc-cgl-rooms',
      titleEn: 'SSC CGL Rooms',
      titleHi: 'SSC CGL विशेष कक्ष',
      descriptionEn: 'Tier-style speed reasoning & mixed GK squad tournaments for serious aspirants.',
      descriptionHi: 'SSC CGL अभ्यर्थियों के लिए 2v2 और 4v4 स्क्वाड मुकाबले।',
      icon: 'trophy',
      accentColor: '#0F766E',
      sortOrder: 3,
      visible: true,
      featured: false,
      examId: sscExam?.id ?? null,
      subjectId: reasonSubj?.id ?? null,
      questionCount: 8,
      secondsPerQuestion: 20,
      matchDurationSec: 160,
      platformFeePercent: 10,
      cancellationPolicyEn:
        'Entry coins lock upon booking and cannot be cancelled manually. Automatic 100% refund applies if match conditions are unmet or Admin cancels.',
    },
    update: {
      visible: true,
      sortOrder: 3,
      examId: sscExam?.id ?? null,
      cancellationPolicyEn:
        'Entry coins lock upon booking and cannot be cancelled manually. Automatic 100% refund applies if match conditions are unmet or Admin cancels.',
    },
  });

  const existingCglOffers = await prisma.duelOffer.count({ where: { categoryId: cglCat.id } });
  if (existingCglOffers === 0) {
    const off2 = await prisma.duelOffer.create({
      data: {
        categoryId: cglCat.id,
        titleEn: 'SSC CGL · 2v2',
        examId: sscExam?.id ?? null,
        subjectId: reasonSubj?.id ?? null,
        teamSize: 2,
        entryCoins: 100,
        prizeCoins: 360,
        questionCount: 8,
        secondsPerQuestion: 20,
        regOpensAt: in25mReg,
        startsAt: in90m,
        registrationCutoffMinutes: 5,
        status: 'LIVE',
      },
    });
    await prisma.duelRoom.create({
      data: { offerId: off2.id, seq: 1, title: 'Tier-1 Scheduled Pair', teamSize: 2, entryCoins: 100, prizeCoins: 360, startsAt: in90m },
    });

    const off4 = await prisma.duelOffer.create({
      data: {
        categoryId: cglCat.id,
        titleEn: 'SSC CGL · 4v4',
        examId: sscExam?.id ?? null,
        subjectId: reasonSubj?.id ?? null,
        teamSize: 4,
        entryCoins: 100,
        prizeCoins: 720,
        questionCount: 8,
        secondsPerQuestion: 20,
        startsAt: in90m,
        registrationCutoffMinutes: 5,
        status: 'LIVE',
      },
    });
    await prisma.duelRoom.create({
      data: { offerId: off4.id, seq: 1, title: 'Grand Squad #1', teamSize: 4, entryCoins: 100, prizeCoins: 720, startsAt: in90m },
    });
  }

  const qa1 = await ensureQaStudent('qa.stake.audit@testwise.local', 'QA', 600);
  const qa2 = await ensureQaStudent('qa.stake.rival@testwise.local', 'Rival QA', 600);

  console.log(
    JSON.stringify({
      ok: true,
      categories: [mathsCat.slug, scienceCat.slug, cglCat.slug],
      qaUsers: [qa1.email, qa2.email],
    }),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
