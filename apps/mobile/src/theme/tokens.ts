/**
 * Design tokens. `light` is the learning/store look from the reference UI;
 * `arena` is the dark navy competitive mode (tournaments, duels, results).
 */
export const palette = {
  amber: '#F59E0B',
  amberDark: '#D97706',
  green: '#10B981',
  blue: '#3B82F6',
  violet: '#8B5CF6',
  red: '#EF4444',
  ink: '#1F2937',
  white: '#FFFFFF',
} as const;

/** Product meaning stays stable across learner and competitive surfaces. */
export const semanticColor = {
  action: palette.amber,
  actionForeground: palette.ink,
  actionText: '#92400E',
  focus: '#B45309',
  successText: '#047857',
  dangerText: '#B91C1C',
  coin: palette.amber,
  victory: palette.green,
  defeat: palette.red,
  ranking: palette.violet,
  pending: palette.amberDark,
} as const;

export interface Theme {
  name: 'light' | 'arena';
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  textFaint: string;
  primary: string;
  primaryText: string;
  success: string;
  info: string;
  danger: string;
  gradient: [string, string];
}

export const light: Theme = {
  name: 'light',
  bg: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceAlt: '#F6F7F9',
  border: '#E5E7EB',
  text: palette.ink,
  textMuted: '#6B7280',
  textFaint: '#6B7280',
  primary: palette.amber,
  primaryText: palette.ink,
  success: palette.green,
  info: palette.blue,
  danger: palette.red,
  gradient: ['#FFFFFF', '#FFFFFF'],
};

export const arena: Theme = {
  name: 'arena',
  bg: '#050A1A',
  surface: '#0F1B3D',
  surfaceAlt: '#16244D',
  border: 'rgba(255,255,255,0.08)',
  text: '#FFFFFF',
  textMuted: 'rgba(255,255,255,0.65)',
  textFaint: 'rgba(255,255,255,0.65)',
  primary: palette.amber,
  primaryText: '#1F2937',
  success: '#34D399',
  info: '#60A5FA',
  danger: '#F87171',
  gradient: ['#0B1530', '#050A1A'],
};

/**
 * Obsidian + Alabaster Editorial tokens for the redesigned Compete & Stake Duels
 * experience (obsidian top header chrome + clean alabaster content sheet).
 */
export const obsidian = {
  bg: '#171A21',
  bgElevated: '#20242E',
  surface: 'rgba(247,245,240,0.08)',
  surfaceHover: 'rgba(247,245,240,0.14)',
  border: 'rgba(247,245,240,0.14)',
  text: '#F7F5F0',
  textMuted: '#C5CAD5',
  accent: '#F5B841',
} as const;

export const arenaLight: Theme = {
  name: 'light',
  bg: '#F3F1EC',
  surface: '#FAF9F5',
  surfaceAlt: '#EBE8E0',
  border: '#DFDCD3',
  text: '#1B1E27',
  textMuted: '#515766',
  textFaint: '#5E6474',
  primary: '#1E222D',
  primaryText: '#F7F5F0',
  success: '#047857',
  info: '#1D4ED8',
  danger: '#B91C1C',
  gradient: ['#FAF9F5', '#FAF9F5'],
};

export const radius = { sm: 10, md: 16, lg: 24, xl: 32, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;

export const fonts = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extrabold: 'PlusJakartaSans_800ExtraBold',
  hindi: 'NotoSansDevanagari_400Regular',
  hindiBold: 'NotoSansDevanagari_700Bold',
} as const;

/** Stable text roles shared by student screens; font families remain language-aware. */
export const typography = {
  page: { size: 28, weight: 'extrabold', leading: 1.25 },
  section: { size: 18, weight: 'bold', leading: 1.35 },
  card: { size: 16, weight: 'bold', leading: 1.4 },
  body: { size: 16, weight: 'regular', leading: 1.55 },
  label: { size: 13, weight: 'semibold', leading: 1.4 },
  caption: { size: 12, weight: 'regular', leading: 1.5 },
  metric: { size: 24, weight: 'extrabold', leading: 1.25 },
} as const;

export type TextVariant = keyof typeof typography;

/** Rank-tier ring colours for avatars in Arena mode (matches the battle reference). */
export const ringColors = ['#F97316', '#EC4899', '#8B5CF6', '#FACC15', '#22D3EE'] as const;
