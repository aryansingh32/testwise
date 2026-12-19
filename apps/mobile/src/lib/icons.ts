import type { Ionicons } from '@expo/vector-icons';
import type { ExamDto } from '@testwise/shared';

export type IoniconName = keyof typeof Ionicons.glyphMap;

export const EXAM_ICON_MAP: Record<string, IoniconName> = {
  briefcase: 'briefcase-outline',
  landmark: 'business-outline',
  atom: 'planet-outline',
  stethoscope: 'medkit-outline',
  medkit: 'medkit-outline',
  scale: 'library-outline',
  library: 'library-outline',
  train: 'train-outline',
  school: 'school-outline',
  graduation: 'ribbon-outline',
  ribbon: 'ribbon-outline',
  trophy: 'trophy-outline',
  flask: 'flask-outline',
  calculator: 'calculator-outline',
  'code-slash': 'code-slash-outline',
  'hardware-chip': 'hardware-chip-outline',
  analytics: 'analytics-outline',
  'shield-checkmark': 'shield-checkmark-outline',
  globe: 'globe-outline',
  compass: 'compass-outline',
  'document-text': 'document-text-outline',
  flash: 'flash-outline',
  sparkles: 'sparkles-outline',
  book: 'book-outline',
};

/**
 * Resolves an exam's visual icon & accent colour from Admin configuration when customised,
 * falling back cleanly to domain-appropriate exam icons (JEE/NEET/SSC/GATE/UPSC/etc.).
 */
export function resolveExamVisual(exam: Pick<ExamDto, 'slug' | 'nameEn' | 'icon' | 'color'>): {
  icon: IoniconName;
  color: string;
} {
  const rawIcon = exam.icon?.trim().toLowerCase() ?? 'book';
  const rawColor = exam.color?.trim() ?? '#F59E0B';
  const hasCustomIcon = Boolean(rawIcon && rawIcon !== 'book' && EXAM_ICON_MAP[rawIcon]);
  const hasCustomColor = Boolean(rawColor && rawColor.toUpperCase() !== '#F59E0B');

  const key = `${exam.slug} ${exam.nameEn}`.toLowerCase();
  let autoIcon: IoniconName = 'school-outline';
  let autoColor = '#B45309';

  if (key.includes('jee') || key.includes('engineering')) {
    autoIcon = 'planet-outline';
    autoColor = '#2563EB';
  } else if (key.includes('neet') || key.includes('next') || key.includes('medical') || key.includes('clinical')) {
    autoIcon = 'medkit-outline';
    autoColor = '#059669';
  } else if (key.includes('iat') || key.includes('iiser') || key.includes('science')) {
    autoIcon = 'flask-outline';
    autoColor = '#7C3AED';
  } else if (key.includes('cpo') || key.includes('gd') || key.includes('police') || key.includes('defence') || key.includes('nda')) {
    autoIcon = 'shield-checkmark-outline';
    autoColor = '#DC2626';
  } else if (key.includes('cgl') || key.includes('bank') || key.includes('ibps')) {
    autoIcon = 'briefcase-outline';
    autoColor = '#B45309';
  } else if (key.includes('chsl') || key.includes('mts') || key.includes('steno')) {
    autoIcon = 'document-text-outline';
    autoColor = '#0F766E';
  } else if (key.includes('gate') && (key.includes('cse') || key.includes('cs') || key.includes('it'))) {
    autoIcon = 'code-slash-outline';
    autoColor = '#4F46E5';
  } else if (key.includes('gate') && (key.includes('ec') || key.includes('electron') || key.includes('ee'))) {
    autoIcon = 'hardware-chip-outline';
    autoColor = '#0891B2';
  } else if (key.includes('gate') || key.includes('data') || key.includes('ai')) {
    autoIcon = 'analytics-outline';
    autoColor = '#9333EA';
  } else if (key.includes('rail') || key.includes('rrb')) {
    autoIcon = 'train-outline';
    autoColor = '#0369A1';
  } else if (key.includes('upsc') || key.includes('law') || key.includes('clat')) {
    autoIcon = 'library-outline';
    autoColor = '#7C2D12';
  }

  return {
    icon: hasCustomIcon ? (EXAM_ICON_MAP[rawIcon] ?? autoIcon) : autoIcon,
    color: hasCustomColor ? rawColor : autoColor,
  };
}

/** Resolves Stake Duel category icons safely so invalid tokens never render `?` glyphs. */
export function resolveCategoryIcon(rawIcon?: string | null, titleOrSlug?: string | null): IoniconName {
  const key = rawIcon?.trim().toLowerCase() ?? '';
  if (key === 'calculator' || key === 'calculator-outline') return 'calculator-outline';
  if (key === 'flask' || key === 'flask-outline') return 'flask-outline';
  if (key === 'globe' || key === 'globe-outline') return 'globe-outline';
  if (key === 'trophy' || key === 'trophy-outline') return 'trophy-outline';
  if (key === 'sparkles' || key === 'sparkles-outline' || key === 'zap') return 'sparkles-outline';
  if (key === 'flash' || key === 'flash-outline' || key === 'swords') return 'flash-outline';
  if (key === 'book' || key === 'book-outline') return 'library-outline';

  const hint = (titleOrSlug ?? '').toLowerCase();
  if (hint.includes('math') || hint.includes('quant') || hint.includes('arith')) return 'calculator-outline';
  if (hint.includes('sci') || hint.includes('chem') || hint.includes('phys') || hint.includes('bio')) return 'flask-outline';
  if (hint.includes('ssc') || hint.includes('gk') || hint.includes('reason')) return 'trophy-outline';
  return 'flash-outline';
}
