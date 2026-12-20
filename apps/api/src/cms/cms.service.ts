import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { Prisma, type Banner, type HomeSection } from '@prisma/client';
import type {
  BannerDto,
  BannerInput,
  ExamDto,
  HomeSectionDto,
  HomeSectionKey,
  SeriesCardDto,
} from '@testwise/shared';
import type { RedisService } from '../common/redis.service';
import { TtlCache } from '../common/ttl-cache';
import { z } from 'zod';

const homeSectionItemSchema = z.object({
  key: z.enum([
    'QUICK_ACTIONS',
    'CONTINUE_LEARNING',
    'MY_BOOKINGS',
    'WALLET_HIGHLIGHT',
    'POPULAR_EXAMS',
    'LIVE_TOURNAMENTS',
    'STAKE_DUELS',
    'TEST_SERIES_SPOTLIGHT',
    'DAILY_MISSIONS',
    'MISTAKES_REMINDER',
    'LEADERBOARD',
  ]),
  titleEn: z.string().trim().min(1).max(80),
  titleHi: z.string().trim().max(80).optional().nullable(),
  subtitleEn: z.string().trim().max(180).optional().nullable(),
  subtitleHi: z.string().trim().max(180).optional().nullable(),
  ctaLabelEn: z.string().trim().max(40).optional().nullable(),
  ctaLabelHi: z.string().trim().max(40).optional().nullable(),
  layoutVariant: z.enum(['AUTO', 'GRID', 'LIST', 'COMPACT', 'CAROUSEL']).default('AUTO'),
  maxItems: z.number().int().min(1).max(24).optional().nullable(),
  config: z.record(z.string(), z.unknown()).optional().nullable(),
  enabled: z.boolean(),
  sortOrder: z.number().int(),
});

export type HomeSectionItemInput = z.infer<typeof homeSectionItemSchema>;
export const singleHomeSectionSchema = homeSectionItemSchema;
export const singleHomeSectionPatchSchema = homeSectionItemSchema.omit({ key: true }).partial();

export const DEFAULT_HOME_SECTIONS: HomeSectionItemInput[] = [
  { key: 'QUICK_ACTIONS', titleEn: 'Quick Actions', titleHi: 'त्वरित कार्य', subtitleEn: null, subtitleHi: null, ctaLabelEn: null, ctaLabelHi: null, layoutVariant: 'COMPACT', maxItems: 6, config: null, enabled: true, sortOrder: 0 },
  { key: 'CONTINUE_LEARNING', titleEn: 'Continue Learning', titleHi: 'अभ्यास जारी रखें', subtitleEn: 'Resume tests & series in progress', subtitleHi: 'अधूरे टेस्ट और सीरीज़ जारी रखें', ctaLabelEn: 'Resume', ctaLabelHi: 'जारी रखें', layoutVariant: 'CAROUSEL', maxItems: 5, config: null, enabled: true, sortOrder: 1 },
  { key: 'MY_BOOKINGS', titleEn: 'My Scheduled Arenas', titleHi: 'मेरे बुक किए गए मुकाबले', subtitleEn: 'Upcoming stake duel rooms you joined', subtitleHi: 'आपके आगामी स्टेक ड्यूल रूम', ctaLabelEn: 'View All', ctaLabelHi: 'सभी देखें', layoutVariant: 'CAROUSEL', maxItems: 5, config: null, enabled: true, sortOrder: 2 },
  { key: 'WALLET_HIGHLIGHT', titleEn: 'Coins & Rewards', titleHi: 'कॉइन और पुरस्कार', subtitleEn: null, subtitleHi: null, ctaLabelEn: 'Open Wallet', ctaLabelHi: 'वॉलेट खोलें', layoutVariant: 'COMPACT', maxItems: 3, config: null, enabled: true, sortOrder: 3 },
  { key: 'POPULAR_EXAMS', titleEn: 'Explore Exam Hubs', titleHi: 'परीक्षा हब देखें', subtitleEn: 'Syllabus, PYQs, mock series & battles', subtitleHi: 'सिलेबस, पिछले प्रश्न, मॉक टेस्ट और मुकाबले', ctaLabelEn: 'All Exams', ctaLabelHi: 'सभी परीक्षाएं', layoutVariant: 'GRID', maxItems: 8, config: null, enabled: true, sortOrder: 4 },
  { key: 'LIVE_TOURNAMENTS', titleEn: 'Live & Upcoming Test Wars', titleHi: 'लाइव और आगामी टेस्ट वॉर्स', subtitleEn: 'Compete nationwide with proctored accuracy', subtitleHi: 'देशभर के छात्रों के साथ प्रतिस्पर्धा करें', ctaLabelEn: 'View Wars', ctaLabelHi: 'सभी देखें', layoutVariant: 'CAROUSEL', maxItems: 6, config: null, enabled: true, sortOrder: 5 },
  { key: 'STAKE_DUELS', titleEn: 'Stake Duels Arena', titleHi: 'स्टेक ड्यूल एरीना', subtitleEn: '1v1 & squad coin challenges', subtitleHi: '1v1 और टीम कॉइन मुकाबले', ctaLabelEn: 'Enter Arena', ctaLabelHi: 'एरीना खोलें', layoutVariant: 'CAROUSEL', maxItems: 6, config: null, enabled: true, sortOrder: 6 },
  { key: 'TEST_SERIES_SPOTLIGHT', titleEn: 'Featured Test Series', titleHi: 'प्रमुख टेस्ट सीरीज़', subtitleEn: 'Exam-grade mock packs by educators', subtitleHi: 'विशेषज्ञों द्वारा तैयार मॉक टेस्ट सीरीज़', ctaLabelEn: 'Browse Store', ctaLabelHi: 'स्टोर देखें', layoutVariant: 'CAROUSEL', maxItems: 6, config: null, enabled: true, sortOrder: 7 },
  { key: 'DAILY_MISSIONS', titleEn: 'Daily Missions', titleHi: 'दैनिक मिशन', subtitleEn: 'Earn bonus XP every day', subtitleHi: 'प्रतिदिन बोनस XP कमाएँ', ctaLabelEn: null, ctaLabelHi: null, layoutVariant: 'LIST', maxItems: 4, config: null, enabled: true, sortOrder: 8 },
  { key: 'MISTAKES_REMINDER', titleEn: 'Mistakes Notebook', titleHi: 'त्रुटि नोटबुक', subtitleEn: 'Revise wrong answers & export study PDFs', subtitleHi: 'गलत प्रश्नों का अभ्यास करें और PDF बनाएं', ctaLabelEn: 'Revise Now', ctaLabelHi: 'पुनरावृत्ति करें', layoutVariant: 'COMPACT', maxItems: 4, config: null, enabled: true, sortOrder: 9 },
  { key: 'LEADERBOARD', titleEn: 'Top Learners', titleHi: 'शीर्ष छात्र', subtitleEn: 'Weekly & all-time XP leaders', subtitleHi: 'XP के आधार पर शीर्ष छात्र', ctaLabelEn: 'Leaderboard', ctaLabelHi: 'लीडरबोर्ड', layoutVariant: 'LIST', maxItems: 5, config: null, enabled: true, sortOrder: 10 },
];

export const EXAM_PUBLIC_SELECT = {
  id: true,
  slug: true,
  nameEn: true,
  nameHi: true,
  category: true,
  icon: true,
  color: true,
  taglineEn: true,
  taglineHi: true,
  descriptionEn: true,
  descriptionHi: true,
  imageUrl: true,
  heroColor: true,
  featured: true,
} as const;

const activeHomeCaches = new Set<TtlCache>();

/** Creates an isolated per-controller TTL cache registered for cross-module invalidation. */
export function createHomeSharedCache(ttlMs = 8_000, maxEntries = 200): TtlCache {
  const cache = new TtlCache(ttlMs, maxEntries);
  activeHomeCaches.add(cache);
  return cache;
}

/** Clears all active shared Home caches (and notifies other replicas over Redis if available). */
export function invalidateHomeCache(redis?: RedisService): void {
  for (const cache of activeHomeCaches) {
    cache.clear();
  }
  if (redis?.enabled && typeof redis.publish === 'function') {
    void redis.publish('home:invalidated', { at: Date.now() }).catch(() => undefined);
  }
}

export function toBannerDto(b: Banner): BannerDto {
  return {
    id: b.id,
    tagEn: b.tagEn,
    tagHi: b.tagHi,
    titleEn: b.titleEn,
    titleHi: b.titleHi,
    subtitleEn: b.subtitleEn,
    subtitleHi: b.subtitleHi,
    ctaEn: b.ctaEn,
    ctaHi: b.ctaHi,
    color: b.color,
    imageUrl: b.imageUrl,
    linkType: b.linkType,
    linkTarget: b.linkTarget,
    examId: b.examId ?? null,
    videoUrl: b.videoUrl,
    placement: b.placement,
    interactiveOverlay: (b.interactiveOverlay as BannerDto['interactiveOverlay']) ?? undefined,
    sortOrder: b.sortOrder,
    active: b.active,
    startsAt: b.startsAt?.toISOString() ?? null,
    endsAt: b.endsAt?.toISOString() ?? null,
  };
}

export function toHomeSectionDto(s: HomeSection): HomeSectionDto {
  return {
    key: s.key as HomeSectionKey,
    titleEn: s.titleEn,
    titleHi: s.titleHi ?? null,
    subtitleEn: s.subtitleEn ?? null,
    subtitleHi: s.subtitleHi ?? null,
    ctaLabelEn: s.ctaLabelEn ?? null,
    ctaLabelHi: s.ctaLabelHi ?? null,
    layoutVariant: s.layoutVariant ?? 'AUTO',
    maxItems: s.maxItems ?? null,
    config:
      s.config && typeof s.config === 'object' && !Array.isArray(s.config)
        ? (s.config as Record<string, unknown>)
        : null,
  };
}

export function buildBannerWriteData(b: BannerInput, previous?: Pick<Banner, 'placement' | 'active'>) {
  const placement = b.placement ?? previous?.placement ?? 'HOME_CAROUSEL';
  const active =
    b.active ??
    previous?.active ??
    (placement === 'HOME_CAROUSEL' ||
      placement === 'HERO_CAROUSEL' ||
      placement === 'STORE_CAROUSEL' ||
      placement === 'EXAM_HUB');
  const startsAt = b.startsAt ? new Date(b.startsAt) : null;
  const endsAt = b.endsAt ? new Date(b.endsAt) : null;
  if (placement === 'EVENT_AD') {
    if (startsAt && endsAt && endsAt <= startsAt) throw new BadRequestException('An event ad must end after it starts.');
    if (active && (!startsAt || !endsAt)) throw new BadRequestException('Set a start and end time before publishing an event ad.');
    if (active && b.linkType === 'TOURNAMENT' && !b.linkTarget) throw new BadRequestException('Select a tournament before publishing an event ad.');
    if (active && b.linkType === 'URL') {
      const target = b.linkTarget && URL.canParse(b.linkTarget) ? new URL(b.linkTarget) : null;
      if (!target || target.protocol !== 'https:' || target.username || target.password) {
        throw new BadRequestException('Use an HTTPS event link without credentials.');
      }
    }
    if (b.linkType !== 'NONE' && b.linkType !== 'TOURNAMENT' && b.linkType !== 'URL') {
      throw new BadRequestException('An event ad can open a tournament or a web page.');
    }
  }
  const { interactiveOverlay, examId, ...rest } = b;
  return {
    ...rest,
    ...(examId !== undefined && { examId: examId || null }),
    placement,
    active,
    startsAt,
    endsAt,
    ...(interactiveOverlay !== undefined
      ? { interactiveOverlay: interactiveOverlay === null ? Prisma.DbNull : (interactiveOverlay as Prisma.InputJsonValue) }
      : {}),
  };
}

export function buildHomeSectionWriteData(s: HomeSectionItemInput) {
  return {
    key: s.key,
    titleEn: s.titleEn,
    titleHi: s.titleHi ?? null,
    subtitleEn: s.subtitleEn ?? null,
    subtitleHi: s.subtitleHi ?? null,
    ctaLabelEn: s.ctaLabelEn ?? null,
    ctaLabelHi: s.ctaLabelHi ?? null,
    layoutVariant: s.layoutVariant ?? 'AUTO',
    maxItems: s.maxItems ?? null,
    config: s.config == null ? Prisma.DbNull : (s.config as Prisma.InputJsonValue),
    enabled: s.enabled,
    sortOrder: s.sortOrder,
  };
}

export function mapPublicTestSeriesRow(
  s: {
    id: string;
    slug: string;
    titleEn: string;
    titleHi: string | null;
    subtitleEn: string | null;
    subtitleHi: string | null;
    pricePaise: number;
    mrpPaise: number | null;
    validityDays: number;
    color: string;
    imageUrl: string | null;
    badgeEn: string | null;
    badgeHi: string | null;
    featured: boolean;
    publishedAt: Date | null;
    createdAt: Date;
    exam: ExamDto | null;
    tests: Array<{ freePreview: boolean }>;
    _count?: { enrollments: number };
  },
  opts: {
    enrolled: boolean;
    bookmarked: boolean;
    rating?: { avg: number; count: number } | null;
  },
): SeriesCardDto {
  const freePreviewCount = s.tests.filter((t) => t.freePreview).length;
  const savingsPaise = s.mrpPaise && s.mrpPaise > s.pricePaise ? s.mrpPaise - s.pricePaise : 0;
  const discountPercent =
    savingsPaise > 0 && s.mrpPaise && s.mrpPaise > 0 ? Math.round((savingsPaise / s.mrpPaise) * 100) : 0;
  const publishedDate = s.publishedAt ?? s.createdAt;
  const isNew = Date.now() - publishedDate.getTime() <= 21 * 86_400_000;

  return {
    id: s.id,
    slug: s.slug,
    titleEn: s.titleEn,
    titleHi: s.titleHi,
    subtitleEn: s.subtitleEn ?? null,
    subtitleHi: s.subtitleHi ?? null,
    examName: s.exam ? { en: s.exam.nameEn, hi: s.exam.nameHi } : null,
    exam: s.exam
      ? {
          id: s.exam.id,
          slug: s.exam.slug,
          nameEn: s.exam.nameEn,
          nameHi: s.exam.nameHi,
          icon: s.exam.icon,
          color: s.exam.color,
        }
      : null,
    hasFreePreview: freePreviewCount > 0,
    freePreviewCount,
    validityDays: s.validityDays,
    publishedAt: publishedDate.toISOString(),
    isNew,
    totalEnrollments: s._count?.enrollments ?? 0,
    rating: opts.rating && opts.rating.count > 0 ? opts.rating.avg : null,
    reviewCount: opts.rating?.count ?? 0,
    bookmarked: opts.bookmarked,
    discountPercent,
    savingsPaise,
    pricePaise: s.pricePaise,
    mrpPaise: s.mrpPaise,
    color: s.color,
    imageUrl: s.imageUrl,
    badgeEn: s.badgeEn,
    badgeHi: s.badgeHi,
    testCount: s.tests.length,
    enrolled: opts.enrolled,
    featured: s.featured,
  };
}

@Injectable()
export class CmsService {
  constructor(@Optional() private readonly redis?: RedisService) {}

  invalidateCache() {
    invalidateHomeCache(this.redis);
  }
}
