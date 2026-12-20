import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { forwardRef, useEffect, useId, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { ApiError, resolveMediaUrl } from '../lib/api';
import { arena, fonts, light, palette, radius, ringColors, semanticColor, typography, type TextVariant, type Theme } from '../theme/tokens';

export type Weight = 'regular' | 'medium' | 'semibold' | 'bold' | 'extrabold';
export const MIN_TOUCH_TARGET = 48;

/** Font family for the current language: Devanagari font for Hindi (it includes Latin glyphs). */
export function useFont() {
  const { i18n } = useTranslation();
  return (weight: Weight = 'regular') => fontFamily(i18n.language, weight);
}

function fontFamily(language: string, weight: Weight) {
  return language === 'hi' ? (weight === 'regular' || weight === 'medium' ? fonts.hindi : fonts.hindiBold) : fonts[weight];
}

export function AppText({
  variant = 'body',
  weight = typography[variant].weight,
  size = typography[variant].size,
  prose = false,
  numeric = false,
  color,
  theme = light,
  muted,
  style,
  ...props
}: TextProps & { variant?: TextVariant; weight?: Weight; size?: number; prose?: boolean; numeric?: boolean; color?: string; theme?: Theme; muted?: boolean }) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const heading = variant === 'page' || variant === 'section';
  const webProps = Platform.OS === 'web' ? { dataSet: { typography: variant, ...(prose && { prose: 'true' }) } } : {};
  const baseLeading = size >= 24 ? 1.25 : typography[variant].leading;
  const leading = language === 'hi' ? Math.max(1.6, baseLeading) : baseLeading;
  return (
    <Text
      accessibilityRole={heading ? 'header' : undefined}
      aria-level={Platform.OS === 'web' && heading ? (variant === 'page' ? 1 : 2) : undefined}
      {...webProps}
      {...props}
      style={[
        { fontFamily: fontFamily(language, weight), fontSize: size, color: color ?? (muted ? theme.textMuted : theme.text), lineHeight: Math.round(size * leading) },
        heading && { flexShrink: 1 },
        prose && { maxWidth: 640 },
        (numeric || variant === 'metric') && { fontVariant: ['tabular-nums'] },
        style,
      ]}
    />
  );
}

export function Screen({
  children,
  theme = light,
  edges = ['top'],
  style,
}: {
  children: ReactNode;
  theme?: Theme;
  edges?: Edge[];
  style?: StyleProp<ViewStyle>;
}) {
  // Landscape phones, tablets, foldables, and split windows can expose left/right cut-outs.
  // Every screen gets those safe edges even when an individual route only specifies top/bottom.
  const safeEdges = Array.from(new Set<Edge>([...edges, 'left', 'right']));
  if (theme.name === 'arena') {
    return (
      <LinearGradient colors={theme.gradient} style={{ flex: 1 }}>
        <SafeAreaView edges={safeEdges} style={[{ flex: 1 }, style]}>
          {children}
        </SafeAreaView>
      </LinearGradient>
    );
  }
  return (
    <SafeAreaView edges={safeEdges} style={[{ flex: 1, backgroundColor: theme.bg }, style]}>
      {children}
    </SafeAreaView>
  );
}

type ButtonVariant = 'primary' | 'dark' | 'secondary' | 'ghost' | 'light';

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  style,
  size = 'lg',
  theme = light,
}: {
  title: string;
  onPress?: PressableProps['onPress'];
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: ComponentProps<typeof Ionicons>['name'];
  style?: StyleProp<ViewStyle>;
  size?: 'md' | 'lg';
  theme?: Theme;
}) {
  const isArena = theme.name === 'arena';
  const bg = {
    primary: semanticColor.action,
    dark: palette.ink,
    secondary: isArena ? arena.surfaceAlt : light.surfaceAlt,
    ghost: 'transparent',
    light: light.surface,
  }[variant];
  const fg = {
    primary: semanticColor.actionForeground,
    dark: light.surface,
    secondary: isArena ? '#FFFFFF' : light.text,
    ghost: isArena ? '#E2E8F0' : semanticColor.actionText,
    light: light.text,
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      aria-disabled={!!(disabled || loading)}
      aria-busy={!!loading}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, minHeight: size === 'lg' ? 54 : MIN_TOUCH_TARGET, opacity: disabled ? 0.56 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={18} color={fg} />}
          <AppText variant="label" weight="bold" size={size === 'lg' ? 15 : 13} color={fg} style={styles.buttonLabel}>
            {title}
          </AppText>
        </>
      )}
    </Pressable>
  );
}

type InputProps = TextInputProps & {
  label: string;
  hint?: string;
  error?: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
};

export const Input = forwardRef<TextInput, InputProps>(
  function Input({ label, hint, error, icon, style, onFocus, onBlur, 'aria-describedby': describedBy, 'aria-invalid': invalid, ...props }, ref) {
    const font = useFont();
    const messageId = useId();
    const message = error || hint;
    const [focused, setFocused] = useState(false);
    return (
      <View style={{ gap: 6 }}>
        <AppText weight="semibold" size={13}>
          {label}
        </AppText>
        <View style={[styles.inputWrap, focused && { borderColor: semanticColor.focus, backgroundColor: light.surface }, error ? { borderColor: semanticColor.dangerText } : null]}>
          {icon && <Ionicons name={icon} size={18} color={focused ? semanticColor.actionText : light.textMuted} />}
          <TextInput
            ref={ref}
            placeholderTextColor={light.textMuted}
            accessibilityLabel={label}
            accessibilityHint={message}
            {...props}
            aria-invalid={Platform.OS === 'web' ? Boolean(error) || invalid : undefined}
            aria-describedby={Platform.OS === 'web'
              ? [describedBy, message ? messageId : null].filter(Boolean).join(' ') || undefined
              : undefined}
            onFocus={(event) => { setFocused(true); onFocus?.(event); }}
            onBlur={(event) => { setFocused(false); onBlur?.(event); }}
            style={[{ flex: 1, minWidth: 0, fontFamily: font('medium'), fontSize: 16, color: palette.ink, paddingVertical: 14 }, style as StyleProp<TextStyle>]}
          />
        </View>
        {message && (
          <AppText nativeID={messageId} accessibilityLiveRegion={error ? 'polite' : undefined} aria-live={error ? 'polite' : undefined} size={12} color={error ? semanticColor.dangerText : light.textMuted}>
            {message}
          </AppText>
        )}
      </View>
    );
  },
);

export function Card({ children, style, theme = light }: { children: ReactNode; style?: StyleProp<ViewStyle>; theme?: Theme }) {
  return (
    <View
      style={[
        styles.card,
        theme.name === 'arena' ? { backgroundColor: theme.surface, borderColor: theme.border } : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Chip({
  label,
  active,
  onPress,
  theme = light,
  compact = false,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  theme?: Theme;
  compact?: boolean;
}) {
  const isArena = theme.name === 'arena';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }} aria-pressed={!!active}
      style={({ pressed }) => [
        styles.chip,
        compact && styles.chipCompact,
        {
          backgroundColor: active
            ? theme.primary
            : isArena
              ? 'rgba(255,255,255,0.08)'
              : theme.surface,
          borderWidth: active || isArena ? 0 : 1,
          borderColor: theme.border,
        },
        pressed && { opacity: 0.75 },
      ]}
    >
      <AppText weight="bold" size={12} color={active ? theme.primaryText : theme.textMuted}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function Pill({ label, color = palette.amber, textColor = color === palette.amber || color === palette.green ? palette.ink : color === palette.red ? '#450A0A' : '#FFFFFF', icon }: { label: string; color?: string; textColor?: string; icon?: ComponentProps<typeof Ionicons>['name'] }) {
  return (
    <View style={[styles.pill, { backgroundColor: color }]}>
      {icon && <Ionicons name={icon} size={11} color={textColor} />}
      <AppText weight="bold" size={11} color={textColor} style={{ flexShrink: 1 }}>
        {label}
      </AppText>
    </View>
  );
}

export function SectionHeader({ title, action, onAction, theme = light }: { title: string; action?: string; onAction?: () => void; theme?: Theme }) {
  return (
    <View style={styles.sectionHeader}>
      <AppText variant="section" theme={theme} style={styles.sectionTitle}>
        {title}
      </AppText>
      {action && (
        <Pressable onPress={onAction} hitSlop={{ top: 12, bottom: 12, left: 10, right: 10 }} accessibilityRole="button" style={{ minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' }}>
          <AppText weight="bold" size={13} color={theme.name === 'arena' ? palette.amber : '#92400E'} style={styles.sectionAction}>
            {action} ›
          </AppText>
        </Pressable>
      )}
    </View>
  );
}

export function Avatar({ name, size = 44, ring = 0, uri, borderColor }: { name: string; size?: number; ring?: number; uri?: string | null; borderColor?: string | null }) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolved = resolveMediaUrl(uri);
  const initials = (name || 'T')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'T';
  const color = borderColor || ringColors[ring % ringColors.length];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2.5, borderColor: color, padding: 2 }}>
      {resolved && !imgFailed ? (
        <Image
          source={{ uri: resolved }}
          onError={() => setImgFailed(true)}
          style={{ width: '100%', height: '100%', borderRadius: size }}
          resizeMode="cover"
        />
      ) : (
        <View style={{ flex: 1, borderRadius: size, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' }}>
          <AppText weight="extrabold" size={Math.max(10, Math.round(size * 0.32))} color="#FFFFFF">
            {initials}
          </AppText>
        </View>
      )}
    </View>
  );
}

export function StateView({
  icon = 'cloud-offline-outline',
  title,
  body,
  action,
  onAction,
  loading,
  theme = light,
}: {
  icon?: ComponentProps<typeof Ionicons>['name'];
  title: string;
  body?: string;
  action?: string;
  onAction?: () => void;
  loading?: boolean;
  theme?: Theme;
}) {
  return (
    <View style={styles.state}>
      <View style={[styles.stateIcon, { backgroundColor: theme.name === 'arena' ? 'rgba(255,255,255,0.06)' : '#FFF9F0' }]}>
        <Ionicons name={icon} size={30} color={palette.amber} />
      </View>
      <AppText variant="section" theme={theme} style={{ textAlign: 'center' }}>
        {title}
      </AppText>
      {body && (
        <AppText variant="body" muted theme={theme} style={{ textAlign: 'center', maxWidth: 360 }}>
          {body}
        </AppText>
      )}
      {action && <Button title={action} onPress={onAction} loading={loading} size="md" style={{ marginTop: 8, paddingHorizontal: 24 }} />}
    </View>
  );
}

export function ErrorState({ error, onRetry, theme }: { error: unknown; onRetry?: () => void; theme?: Theme }) {
  const { t } = useTranslation();
  const [retrying, setRetrying] = useState(false);
  const status = error instanceof ApiError ? error.status : undefined;
  const offline = status === 0;
  const temporary = status === 429 || (status !== undefined && status >= 500);
  const body = offline
    ? t('common.offlineRecovery')
    : temporary
      ? t('common.serviceRecovery')
      : (error as Error | undefined)?.message;
  const retry = onRetry ? async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await onRetry();
    } catch {
      // The owning request displays its latest error.
    } finally {
      setRetrying(false);
    }
  } : undefined;
  return (
    <StateView
      theme={theme}
      icon={offline ? 'cloud-offline-outline' : 'alert-circle-outline'}
      title={offline ? t('common.offline') : t('common.error')}
      body={body}
      action={onRetry ? t('common.retry') : undefined}
      onAction={retry}
      loading={retrying}
    />
  );
}

export function Loading({
  theme = light,
  compact = false,
  label,
}: {
  theme?: Theme;
  compact?: boolean;
  label?: string;
}) {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (compact) return;
    const timer = setTimeout(() => setSlow(true), 4_000);
    return () => clearTimeout(timer);
  }, [compact]);

  if (compact) {
    return (
      <View
        style={[styles.state, styles.stateCompact]}
        accessibilityRole="progressbar"
        accessibilityLabel={label || t('common.loading')}
        accessibilityState={{ busy: true }}
      >
        <ActivityIndicator
          size="small"
          color={theme.name === 'arena' ? '#FFFFFF' : palette.amber}
        />
        {label ? (
          <AppText size={13} weight="semibold" theme={theme} muted style={{ textAlign: 'center' }}>
            {label}
          </AppText>
        ) : null}
      </View>
    );
  }

  const isDark = theme.name === 'arena';
  const shimmerAttr = Platform.OS === 'web' ? ({ dataSet: { twShimmer: isDark ? 'dark' : 'light' } } as object) : {};
  const barBg = isDark ? 'rgba(255,255,255,0.09)' : '#ECEEF2';
  const cardBg = isDark ? 'rgba(255,255,255,0.04)' : theme.surface;
  const cardBorder = isDark ? 'rgba(255,255,255,0.08)' : theme.border;

  return (
    <View
      style={{
        flex: 1,
        width: '100%',
        backgroundColor: theme.bg,
        paddingHorizontal: 16,
        paddingTop: 16,
        gap: 14,
        ...(Platform.OS === 'web' ? ({ minHeight: 280 } as object) : {}),
      }}
      accessibilityRole="progressbar"
      accessibilityLabel={label || t('common.loading')}
      accessibilityState={{ busy: true }}
    >
      {/* Hero summary placeholder */}
      <View
        style={{
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: cardBorder,
          backgroundColor: cardBg,
          padding: 16,
          gap: 10,
        }}
      >
        <View style={{ width: '42%', height: 14, borderRadius: 7, backgroundColor: barBg }} {...shimmerAttr} />
        <View style={{ width: '68%', height: 26, borderRadius: 8, backgroundColor: barBg }} {...shimmerAttr} />
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
          <View style={{ flex: 1, height: 38, borderRadius: 10, backgroundColor: barBg }} {...shimmerAttr} />
          <View style={{ flex: 1, height: 38, borderRadius: 10, backgroundColor: barBg }} {...shimmerAttr} />
        </View>
      </View>

      {/* Structured list placeholders matching card rhythm */}
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          style={{
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: cardBorder,
            backgroundColor: cardBg,
            padding: 14,
            gap: 9,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ width: i === 1 ? '56%' : '66%', height: 15, borderRadius: 7, backgroundColor: barBg }} {...shimmerAttr} />
            <View style={{ width: 52, height: 20, borderRadius: 10, backgroundColor: barBg }} {...shimmerAttr} />
          </View>
          <View style={{ width: i === 2 ? '72%' : '84%', height: 12, borderRadius: 6, backgroundColor: barBg }} {...shimmerAttr} />
        </View>
      ))}

      {(label || slow) ? (
        <AppText
          size={12}
          weight="medium"
          theme={theme}
          muted
          accessibilityLiveRegion="polite"
          style={{ textAlign: 'center', marginTop: 4 }}
        >
          {label || 'Still connecting — slow network, hang tight…'}
        </AppText>
      ) : null}
    </View>
  );
}

export { arena, light };

const styles = StyleSheet.create({
  button: {
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  buttonLabel: { flexShrink: 1, textAlign: 'center' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    minHeight: 52,
    gap: 10,
    backgroundColor: light.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: light.border,
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: light.border,
    padding: 16,
  },
  chipCompact: { paddingHorizontal: 12 },
  chip: { paddingHorizontal: 16, paddingVertical: 9, minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', borderRadius: radius.sm + 2 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 8 },
  sectionTitle: { flex: 1, minWidth: 0 },
  sectionAction: { textAlign: 'right' },
  state: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 20, gap: 10 },
  stateCompact: { paddingHorizontal: 16, paddingVertical: 12, gap: 6 },
  stateIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
});
