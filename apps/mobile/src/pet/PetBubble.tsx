import { Ionicons } from '@expo/vector-icons';
import type { PetContextDto, PetTutorial } from '@testwise/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useReducedMotion } from '../components/Motion';
import { AppText, useFont } from '../components/ui';
import { useAnimatedValue } from '../lib/animated';
import { arena, light, palette, radius, semanticColor } from '../theme/tokens';

export type PetQuickReply = {
  id: string;
  label: string;
  onPress: () => void;
};

export type PetMessageCard = {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  copyLabel?: string;
  onCopy?: () => void;
  shareLabel?: string;
  onShare?: () => void;
  scrollLabel?: string;
  onScroll?: () => void;
  skipLabel?: string;
  onSkip?: () => void;
  quickReplies?: PetQuickReply[];
};

export type PetRecommendation = {
  id: string;
  title: string;
  detail?: string;
  badge?: string;
  actionLabel: string;
  onPress: () => void;
};

export type SupportTicketPayload = {
  category: 'GENERAL' | 'TECHNICAL' | 'PAYMENT' | 'RESULT_APPEAL' | 'ACCOUNT';
  subject: string;
  message: string;
};

const SUPPORT_CATEGORIES: SupportTicketPayload['category'][] = [
  'GENERAL',
  'TECHNICAL',
  'PAYMENT',
  'RESULT_APPEAL',
  'ACCOUNT',
];

export interface PetStarterQuestItem {
  id: string;
  label: string;
  done: boolean;
  onPress: () => void;
}

export function PetBubble({
  hi,
  dark,
  width,
  maxHeight = 480,
  petSize,
  petX,
  petY,
  bubbleLeft,
  bubbleY,
  tail,
  currentRoute,
  pageTitle,
  subTabLabel,
  contextSummary,
  onLayoutHeight,
  tutorial,
  tutorialStepIndex,
  tutorialTotalSteps,
  tutorialNextLabel,
  targetOffscreen,
  onScrollToTutorial,
  onNextTutorial,
  onDismissTutorial,
  onSkipTutorialTour,
  messageCard,
  onCloseMessage,
  menuOpen,
  petName,
  starterQuests = [],
  recommendations = [],
  quickReplies = [],
  canGuideHere = false,
  onGuideHere,
  continueTourLabel,
  onContinueTour,
  supportEnabled = true,
  onOpenSupportPanel,
  onAskQuestion,
  quietMotion = false,
  onCloseMenu,
  supportOpen,
  supportContext,
  supportBusy,
  supportError,
  supportSuccessId,
  initialSupportSubject,
  initialSupportView,
  onSubmitSupport,
  onOpenSupportPage,
  onOpenTicket,
  onBackToMenu,
  onCloseSupport,
}: {
  hi: boolean;
  dark: boolean;
  width: number;
  maxHeight?: number;
  petSize: number;
  petX: number;
  petY: number;
  bubbleLeft: number;
  bubbleY: number;
  tail: 'bottom' | 'top' | 'left' | 'right';
  currentRoute: string;
  pageTitle: string;
  subTabLabel?: string;
  contextSummary: string;
  onLayoutHeight: (h: number) => void;
  tutorial: PetTutorial | null;
  tutorialStepIndex?: number;
  tutorialTotalSteps?: number;
  tutorialNextLabel?: string;
  targetOffscreen: boolean;
  onScrollToTutorial: () => void;
  onNextTutorial: () => void;
  onDismissTutorial: () => void;
  onSkipTutorialTour?: () => void;
  messageCard: PetMessageCard | null;
  onCloseMessage: () => void;
  menuOpen: boolean;
  petName: string;
  starterQuests?: PetStarterQuestItem[];
  recommendations?: PetRecommendation[];
  quickReplies?: PetQuickReply[];
  canGuideHere?: boolean;
  onGuideHere?: () => void;
  continueTourLabel?: string;
  onContinueTour?: () => void;
  supportEnabled?: boolean;
  onOpenSupportPanel?: () => void;
  onAskQuestion?: (question: string) => void;
  quietMotion?: boolean;
  onCloseMenu: () => void;
  supportOpen: boolean;
  supportContext: PetContextDto['support'] | null;
  supportBusy: boolean;
  supportError: string | null;
  supportSuccessId: string | null;
  initialSupportSubject?: string;
  initialSupportView?: 'overview' | 'compose' | 'confirm';
  onSubmitSupport: (payload: SupportTicketPayload) => void;
  onOpenSupportPage: () => void;
  onOpenTicket: (id: string) => void;
  onBackToMenu?: () => void;
  onCloseSupport: () => void;
}) {
  const { t } = useTranslation();
  const font = useFont();
  const systemReducedMotion = useReducedMotion();
  const effectiveReducedMotion = quietMotion || systemReducedMotion;
  const [measuredHeight, setMeasuredHeight] = useState(160);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [quickQuestion, setQuickQuestion] = useState('');
  const [supportView, setSupportView] = useState<'overview' | 'compose' | 'confirm'>('overview');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);
  const [category, setCategory] = useState<SupportTicketPayload['category']>('GENERAL');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const supportPrefillKey = supportOpen ? `${initialSupportView ?? ''}:${initialSupportSubject ?? ''}` : '';
  const [prevSupportPrefillKey, setPrevSupportPrefillKey] = useState(supportPrefillKey);
  if (supportPrefillKey !== prevSupportPrefillKey) {
    setPrevSupportPrefillKey(supportPrefillKey);
    if (supportPrefillKey) {
      if (initialSupportView) setSupportView(initialSupportView);
      if (initialSupportSubject) setSubject(initialSupportSubject);
    }
  }

  // Focus management for accessibility (web only, never steals focus on passive page-load cards).
  const focusScopeRef = useRef<HTMLDivElement | null>(null);
  const lastFocusedElementRef = useRef<HTMLElement | null>(null);
  const isModalPanel = Boolean(menuOpen || supportOpen);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isModalPanel) {
      if (!lastFocusedElementRef.current) {
        lastFocusedElementRef.current = document.activeElement as HTMLElement | null;
      }
      const timer = setTimeout(() => {
        const el = focusScopeRef.current;
        const focusable = el?.querySelector<HTMLElement>(
          'button, [href], input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])',
        );
        focusable?.focus();
      }, 40);
      return () => clearTimeout(timer);
    }
    if (lastFocusedElementRef.current) {
      lastFocusedElementRef.current.focus();
      lastFocusedElementRef.current = null;
    }
  }, [isModalPanel]);

  const handleCloseSupport = () => {
    setSupportView('overview');
    onCloseSupport();
  };

  const appear = useAnimatedValue(effectiveReducedMotion ? 1 : 0);

  useEffect(() => {
    if (effectiveReducedMotion) {
      appear.setValue(1);
      return;
    }
    appear.setValue(0);
    const anim = Animated.timing(appear, {
      toValue: 1,
      duration: 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    anim.start();
    return () => anim.stop();
  }, [appear, effectiveReducedMotion, tutorial?.id, messageCard?.text, menuOpen, supportOpen]);

  const theme = dark ? arena : light;
  const bg = theme.surface;
  const border = dark ? 'rgba(255,255,255,0.14)' : theme.border;
  const ink = theme.text;
  const muted = dark ? 'rgba(255,255,255,0.82)' : '#4B5563';
  const dangerText = dark ? theme.danger : semanticColor.dangerText;
  const focusRing = dark ? arena.primary : semanticColor.focus;
  const chipBg = theme.surfaceAlt;
  const accentText = dark ? palette.amber : semanticColor.actionText;
  const highlightBg = dark ? 'rgba(245,158,11,0.14)' : '#FFFBEB';
  const highlightBorder = dark ? 'rgba(245,158,11,0.4)' : '#FDE68A';

  const bodyMaxHeight = Math.max(120, maxHeight - 84);

  const tailStyle = (() => {
    const base = {
      position: 'absolute' as const,
      width: 12,
      height: 12,
      backgroundColor: bg,
      borderColor: border,
      transform: [{ rotate: '45deg' }],
    };
    const horizCenter = Math.max(16, Math.min(width - 28, petX + petSize / 2 - bubbleLeft - 6));
    const vertCenter = Math.max(14, Math.min(Math.max(14, measuredHeight - 26), petY + petSize / 2 - bubbleY - 6));

    if (tail === 'bottom') {
      return { ...base, left: horizCenter, bottom: -6, borderRightWidth: dark ? 1 : 0, borderBottomWidth: dark ? 1 : 0 };
    }
    if (tail === 'top') {
      return { ...base, left: horizCenter, top: -6, borderLeftWidth: dark ? 1 : 0, borderTopWidth: dark ? 1 : 0 };
    }
    if (tail === 'right') {
      return { ...base, right: -6, top: vertCenter, borderRightWidth: dark ? 1 : 0, borderTopWidth: dark ? 1 : 0 };
    }
    return { ...base, left: -6, top: vertCenter, borderLeftWidth: dark ? 1 : 0, borderBottomWidth: dark ? 1 : 0 };
  })();

  const actionBtn = (label: string, onPress: () => void, primary = false, disabled = false) => (
    <Pressable
      key={label}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      onFocus={() => setFocusedKey(`btn:${label}`)}
      onBlur={() => setFocusedKey((c) => (c === `btn:${label}` ? null : c))}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionBtn,
        primary ? { backgroundColor: palette.amber } : { backgroundColor: chipBg, borderWidth: 1, borderColor: border },
        focusedKey === `btn:${label}` && { borderWidth: 2, borderColor: focusRing },
        disabled && { opacity: 0.45 },
        pressed && !disabled && { opacity: 0.82 },
      ]}
    >
      <AppText color={primary ? palette.ink : ink} size={13} weight="bold">
        {label}
      </AppText>
    </Pressable>
  );

  const closeIconBtn = (label: string, onPress: () => void, keyId: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onFocus={() => setFocusedKey(keyId)}
      onBlur={() => setFocusedKey((c) => (c === keyId ? null : c))}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconClose,
        focusedKey === keyId && { borderWidth: 2, borderColor: focusRing },
        pressed && { opacity: 0.72 },
      ]}
    >
      <Ionicons name="close" size={18} color={muted} />
    </Pressable>
  );

  const submitQuickAsk = () => {
    const trimmed = quickQuestion.trim();
    if (!trimmed) {
      onOpenSupportPanel?.();
      return;
    }
    setQuickQuestion('');
    if (onAskQuestion) {
      onAskQuestion(trimmed);
    } else {
      onOpenSupportPanel?.();
    }
  };

  const renderQuickReplies = (items: PetQuickReply[]) => {
    if (!items.length) return null;
    return (
      <View style={styles.quickReplyRow}>
        {items.slice(0, 3).map((qr) => (
          <Pressable
            key={qr.id}
            accessibilityRole="button"
            accessibilityLabel={qr.label}
            onFocus={() => setFocusedKey(`qr:${qr.id}`)}
            onBlur={() => setFocusedKey((c) => (c === `qr:${qr.id}` ? null : c))}
            onPress={qr.onPress}
            style={({ pressed }) => [
              styles.quickReplyChip,
              { backgroundColor: chipBg, borderColor: focusedKey === `qr:${qr.id}` ? focusRing : border },
              focusedKey === `qr:${qr.id}` && { borderWidth: 2 },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={13} color={accentText} />
            <AppText size={12} weight="semibold" color={ink} numberOfLines={1}>
              {qr.label}
            </AppText>
          </Pressable>
        ))}
      </View>
    );
  };

  const clampedCardWidth = Math.min(324, width);

  return (
    <Animated.View
      ref={focusScopeRef as never}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        setMeasuredHeight(h);
        onLayoutHeight(h);
      }}
      testID="pet-speech"
      nativeID="pet-speech"
      role={Platform.OS === 'web' && isModalPanel ? 'dialog' : undefined}
      accessibilityLabel={`${petName} · ${pageTitle}`}
      accessibilityViewIsModal={isModalPanel}
      accessibilityLiveRegion="polite"
      style={[
        styles.card,
        {
          left: bubbleLeft,
          top: bubbleY,
          width: clampedCardWidth,
          maxHeight,
          backgroundColor: bg,
          borderColor: border,
          borderWidth: dark ? 1 : 0,
          boxShadow: dark ? '0 16px 36px rgba(0,0,0,0.48)' : '0 12px 30px rgba(15,23,42,0.16)',
          transform: effectiveReducedMotion
            ? undefined
            : [
                {
                  translateY: appear.interpolate({
                    inputRange: [0, 1],
                    outputRange: [4, 0],
                  }),
                },
                {
                  scale: appear.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.97, 1],
                  }),
                },
              ],
        },
      ]}
    >
      <View pointerEvents="none" style={tailStyle} />

      {Boolean(tutorial) && tutorial && (
        <View style={{ gap: 8 }}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <AppText color={ink} size={14} weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
                {petName} · {pageTitle}
              </AppText>
              {Boolean(tutorialStepIndex && tutorialTotalSteps && tutorialTotalSteps > 1) && (
                <View style={[styles.stepBadge, { backgroundColor: chipBg, borderColor: border }]}>
                  <AppText numeric color={muted} size={11} weight="bold">
                    {tutorialStepIndex}/{tutorialTotalSteps}
                  </AppText>
                </View>
              )}
            </View>
            {closeIconBtn(t('pet.dismiss'), onDismissTutorial, 'tut:close')}
          </View>

          <ScrollView style={{ maxHeight: bodyMaxHeight }} contentContainerStyle={{ gap: 8 }} showsVerticalScrollIndicator={false}>
            <AppText color={ink} size={13} weight="medium">
              {hi ? tutorial.hi : tutorial.en}
            </AppText>
            {tutorial.completion === 'interact' && (
              <View style={[styles.interactNotice, { backgroundColor: highlightBg, borderColor: highlightBorder }]}>
                <Ionicons name="hand-left-outline" size={16} color={accentText} />
                <AppText color={accentText} size={12} weight="bold" style={{ flex: 1 }}>
                  {t('pet.tapHighlightedHint')}
                </AppText>
              </View>
            )}
            {targetOffscreen && (
              <AppText color={muted} size={12}>
                {t('pet.offscreenHint')}
              </AppText>
            )}
            <View style={styles.btnRow}>
              {targetOffscreen && actionBtn(t('pet.showMe'), onScrollToTutorial, tutorial.completion === 'interact')}
              {tutorial.completion === 'acknowledge' &&
                actionBtn(tutorialNextLabel || t('pet.gotIt'), onNextTutorial, true)}
              {actionBtn(t('pet.dismiss'), onDismissTutorial, false)}
              {Boolean(tutorial.next && onSkipTutorialTour) && actionBtn(t('pet.skipTour'), onSkipTutorialTour!, false)}
            </View>
          </ScrollView>
        </View>
      )}

      {Boolean(messageCard) && messageCard && (
        <View style={{ gap: 8 }}>
          <View style={styles.headerRow}>
            <AppText color={ink} size={14} weight="bold" numberOfLines={1} style={{ flex: 1 }}>
              {petName} · {pageTitle}
            </AppText>
            {closeIconBtn(t('common.close'), onCloseMessage, 'msg:close')}
          </View>
          <ScrollView style={{ maxHeight: bodyMaxHeight }} contentContainerStyle={{ gap: 8 }} showsVerticalScrollIndicator={false}>
            <AppText numeric color={ink} size={13} weight="medium">
              {messageCard.text}
            </AppText>
            {Boolean(messageCard.quickReplies?.length) && renderQuickReplies(messageCard.quickReplies!)}
            <View style={styles.btnRow}>
              {messageCard.scrollLabel && messageCard.onScroll && actionBtn(messageCard.scrollLabel, messageCard.onScroll, true)}
              {messageCard.actionLabel &&
                messageCard.onAction &&
                actionBtn(messageCard.actionLabel, messageCard.onAction, !messageCard.scrollLabel)}
              {messageCard.secondaryActionLabel &&
                messageCard.onSecondaryAction &&
                actionBtn(messageCard.secondaryActionLabel, messageCard.onSecondaryAction, false)}
              {messageCard.copyLabel && messageCard.onCopy && actionBtn(messageCard.copyLabel, messageCard.onCopy, false)}
              {messageCard.shareLabel && messageCard.onShare && actionBtn(messageCard.shareLabel, messageCard.onShare, false)}
              {messageCard.skipLabel && messageCard.onSkip
                ? actionBtn(messageCard.skipLabel, messageCard.onSkip)
                : actionBtn(t('common.close'), onCloseMessage)}
            </View>
          </ScrollView>
        </View>
      )}

      {supportOpen && (
        <View style={{ gap: 8 }} testID="pet-support-panel">
          <View style={styles.headerRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
              {Boolean(onBackToMenu) && supportView === 'overview' && !supportSuccessId && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.back')}
                  onPress={onBackToMenu}
                  style={styles.iconClose}
                >
                  <Ionicons name="chevron-back" size={18} color={muted} />
                </Pressable>
              )}
              <Ionicons name="help-buoy-outline" size={17} color={accentText} />
              <AppText color={ink} size={14} weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
                {t('pet.supportTitle')}
              </AppText>
            </View>
            {closeIconBtn(t('pet.closeSupport'), handleCloseSupport, 'sup:close')}
          </View>

          <ScrollView
            style={{ maxHeight: bodyMaxHeight }}
            contentContainerStyle={{ gap: 10 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {supportSuccessId ? (
              <View style={{ gap: 8 }}>
                <AppText color={ink} size={13}>
                  {t('pet.supportSubmittedBody')}
                </AppText>
                <View style={styles.btnRow}>
                  {actionBtn(
                    t('pet.openTicket'),
                    () => {
                      setSupportView('overview');
                      onOpenTicket(supportSuccessId);
                    },
                    true,
                  )}
                  {actionBtn(t('common.close'), handleCloseSupport)}
                </View>
              </View>
            ) : supportView === 'overview' ? (
              <View style={{ gap: 8 }}>
                {supportContext?.latestTicket && (
                  <Pressable
                    accessibilityRole="button"
                    onFocus={() => setFocusedKey('support:ticket')}
                    onBlur={() => setFocusedKey((c) => (c === 'support:ticket' ? null : c))}
                    onPress={() => onOpenTicket(supportContext.latestTicket!.id)}
                    style={[
                      styles.miniCard,
                      { backgroundColor: chipBg, borderColor: focusedKey === 'support:ticket' ? focusRing : border, borderWidth: focusedKey === 'support:ticket' ? 2 : 1 },
                    ]}
                  >
                    <AppText color={ink} size={13} weight="bold" numberOfLines={1}>
                      {supportContext.latestTicket.subject}
                    </AppText>
                    <AppText color={muted} size={12}>
                      {t('pet.latestTicket')} {supportContext.latestTicket.status}
                    </AppText>
                  </Pressable>
                )}

                {!!supportContext?.faqs?.length && (
                  <View style={{ gap: 6 }}>
                    {supportContext.faqs.slice(0, 3).map((faq) => {
                      const expanded = expandedFaqId === faq.id;
                      return (
                        <Pressable
                          key={faq.id}
                          accessibilityRole="button"
                          accessibilityState={{ expanded }}
                          onFocus={() => setFocusedKey(`faq:${faq.id}`)}
                          onBlur={() => setFocusedKey((c) => (c === `faq:${faq.id}` ? null : c))}
                          onPress={() => setExpandedFaqId(expanded ? null : faq.id)}
                          style={[
                            styles.miniCard,
                            { backgroundColor: chipBg, borderColor: focusedKey === `faq:${faq.id}` ? focusRing : border, borderWidth: focusedKey === `faq:${faq.id}` ? 2 : 1 },
                          ]}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <AppText color={ink} size={12} weight="semibold" style={{ flex: 1 }}>
                              {hi ? faq.questionHi || faq.questionEn : faq.questionEn}
                            </AppText>
                            <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={muted} />
                          </View>
                          {expanded && (
                            <AppText color={muted} size={12} style={{ marginTop: 4 }}>
                              {hi ? faq.answerHi || faq.answerEn : faq.answerEn}
                            </AppText>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                )}

                {supportContext && (
                  <AppText color={muted} size={12}>
                    {supportContext.contactEmail} · {hi ? supportContext.hoursHi : supportContext.hoursEn}
                  </AppText>
                )}

                <View style={styles.btnRow}>
                  {supportContext?.ticketsEnabled !== false &&
                    actionBtn(
                      t('pet.contactSupport'),
                      () => {
                        if (!subject.trim()) {
                          setSubject(t('pet.supportRouteSubject', { page: pageTitle }));
                        }
                        setSupportView('compose');
                      },
                      true,
                    )}
                  {actionBtn(t('pet.allFaqs'), onOpenSupportPage)}
                </View>
              </View>
            ) : supportView === 'compose' ? (
              <View style={{ gap: 8 }}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {SUPPORT_CATEGORIES.map((cat) => (
                    <Pressable
                      key={cat}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: category === cat }}
                      onFocus={() => setFocusedKey(`cat:${cat}`)}
                      onBlur={() => setFocusedKey((cf) => (cf === `cat:${cat}` ? null : cf))}
                      onPress={() => setCategory(cat)}
                      style={[
                        styles.catChip,
                        { backgroundColor: category === cat ? palette.amber : chipBg, borderColor: border, borderWidth: 1 },
                        focusedKey === `cat:${cat}` && { borderWidth: 2, borderColor: focusRing },
                      ]}
                    >
                      <AppText size={12} weight="bold" color={category === cat ? palette.ink : ink}>
                        {t(`pet.categories.${cat}`)}
                      </AppText>
                    </Pressable>
                  ))}
                </ScrollView>
                <TextInput
                  value={subject}
                  onChangeText={setSubject}
                  placeholder={t('pet.subjectPlaceholder')}
                  placeholderTextColor={muted}
                  accessibilityLabel={t('pet.subjectLabel')}
                  style={[styles.input, { color: ink, borderColor: border, fontFamily: font('medium') }]}
                />
                <TextInput
                  value={body}
                  onChangeText={setBody}
                  multiline
                  placeholder={t('pet.messagePlaceholder')}
                  placeholderTextColor={muted}
                  accessibilityLabel={t('pet.messageLabel')}
                  style={[styles.input, { color: ink, borderColor: border, minHeight: 68, textAlignVertical: 'top', fontFamily: font('regular') }]}
                />
                {supportError && (
                  <AppText size={12} color={dangerText}>
                    {supportError}
                  </AppText>
                )}
                <View style={styles.btnRow}>
                  {actionBtn(
                    t('pet.review'),
                    () => setSupportView('confirm'),
                    true,
                    subject.trim().length < 3 || body.trim().length < 3,
                  )}
                  {actionBtn(t('common.back'), () => setSupportView('overview'))}
                </View>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                <AppText color={muted} size={12} weight="bold">
                  {t('pet.confirmTitle')}
                </AppText>
                <View style={[styles.miniCard, { backgroundColor: chipBg, borderColor: border, borderWidth: 1 }]}>
                  <AppText color={ink} size={12} weight="bold">
                    {t(`pet.categories.${category}`)} · {subject.trim()}
                  </AppText>
                  <AppText color={muted} size={12} style={{ marginTop: 4 }} numberOfLines={4}>
                    {body.trim()}
                  </AppText>
                  <AppText color={muted} size={12} style={{ marginTop: 4 }}>
                    {t('pet.contextLabel')} {pageTitle}
                  </AppText>
                </View>
                {supportError && (
                  <AppText size={12} color={dangerText}>
                    {supportError}
                  </AppText>
                )}
                <View style={styles.btnRow}>
                  {supportBusy ? (
                    <ActivityIndicator size="small" color={palette.amber} />
                  ) : (
                    actionBtn(
                      t('pet.confirmAndSend'),
                      () =>
                        onSubmitSupport({
                          category,
                          subject: subject.trim(),
                          message: `${body.trim()}\n[Screen: ${currentRoute}]`,
                        }),
                      true,
                    )
                  )}
                  {actionBtn(t('pet.edit'), () => setSupportView('compose'), false, supportBusy)}
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      )}

      {menuOpen && (
        <View style={{ gap: 8 }}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <AppText color={ink} size={15} weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
                {petName} · {pageTitle}
              </AppText>
              {Boolean(subTabLabel) && (
                <View style={[styles.stepBadge, { backgroundColor: chipBg, borderColor: border }]}>
                  <AppText color={accentText} size={11} weight="bold" numberOfLines={1}>
                    {subTabLabel}
                  </AppText>
                </View>
              )}
            </View>
            {closeIconBtn(t('common.close'), onCloseMenu, 'menu:close')}
          </View>

          <ScrollView
            style={{ maxHeight: bodyMaxHeight }}
            contentContainerStyle={styles.scrollBody}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <AppText numeric color={ink} size={13}>
              {contextSummary}
            </AppText>

            {starterQuests.length > 0 && starterQuests.some((q) => !q.done) && (
              <View style={[styles.recBox, { backgroundColor: chipBg, borderColor: border, gap: 6 }]}>
                <View style={styles.recTop}>
                  <AppText color={ink} size={12} weight="bold">
                    {hi ? 'स्टार्टर गाइड' : 'Starter Guide'}
                  </AppText>
                  <AppText numeric color={accentText} size={11} weight="bold">
                    {starterQuests.filter((q) => q.done).length}/{starterQuests.length}
                  </AppText>
                </View>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: border, overflow: 'hidden' }}>
                  <View
                    style={{
                      height: '100%',
                      borderRadius: 2,
                      backgroundColor: palette.amber,
                      width: `${Math.round((starterQuests.filter((q) => q.done).length / starterQuests.length) * 100)}%`,
                    }}
                  />
                </View>
                <View style={{ gap: 2 }}>
                  {starterQuests.map((quest) => (
                    <Pressable
                      key={quest.id}
                      accessibilityRole="button"
                      accessibilityState={{ checked: quest.done }}
                      onPress={quest.onPress}
                      style={({ pressed }) => [
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          paddingVertical: 4,
                        },
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <Ionicons
                        name={quest.done ? 'checkmark-circle' : 'ellipse-outline'}
                        size={15}
                        color={quest.done ? '#047857' : muted}
                      />
                      <AppText
                        size={12}
                        weight={quest.done ? 'medium' : 'semibold'}
                        color={quest.done ? muted : ink}
                        style={{
                          flex: 1,
                          textDecorationLine: quest.done ? 'line-through' : 'none',
                        }}
                        numberOfLines={1}
                      >
                        {quest.label}
                      </AppText>
                      {!quest.done && <Ionicons name="chevron-forward" size={13} color={muted} />}
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {recommendations.length > 0 && (
              <View style={{ gap: 8 }}>
                {recommendations.slice(0, 3).map((rec) => (
                  <View
                    key={rec.id}
                    style={[styles.recBox, { backgroundColor: chipBg, borderColor: border }]}
                  >
                    <View style={styles.recTop}>
                      <AppText color={ink} size={13} weight="bold" style={{ flex: 1 }}>
                        {rec.title}
                      </AppText>
                      {Boolean(rec.badge) && (
                        <View style={[styles.badgePill, { backgroundColor: highlightBg, borderColor: highlightBorder }]}>
                          <AppText numeric size={11} weight="bold" color={accentText}>
                            {rec.badge}
                          </AppText>
                        </View>
                      )}
                    </View>
                    {Boolean(rec.detail) && (
                      <AppText numeric color={muted} size={12} numberOfLines={2}>
                        {rec.detail}
                      </AppText>
                    )}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={rec.actionLabel}
                      onFocus={() => setFocusedKey(`rec:${rec.id}`)}
                      onBlur={() => setFocusedKey((c) => (c === `rec:${rec.id}` ? null : c))}
                      onPress={rec.onPress}
                      style={({ pressed }) => [
                        styles.recActionBtn,
                        { backgroundColor: palette.amber },
                        focusedKey === `rec:${rec.id}` && { borderWidth: 2, borderColor: focusRing },
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <AppText size={13} weight="bold" color={palette.ink}>
                        {rec.actionLabel}
                      </AppText>
                      <Ionicons name="arrow-forward" size={14} color={palette.ink} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}

            {Boolean(quickReplies.length) && renderQuickReplies(quickReplies)}

            {(Boolean(continueTourLabel && onContinueTour) || canGuideHere) && (
              <View style={styles.btnRow}>
                {Boolean(continueTourLabel && onContinueTour) && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={continueTourLabel}
                    onFocus={() => setFocusedKey('menu:continueTour')}
                    onBlur={() => setFocusedKey((c) => (c === 'menu:continueTour' ? null : c))}
                    onPress={onContinueTour}
                    style={({ pressed }) => [
                      styles.actionBtn,
                      styles.inlineBtn,
                      { backgroundColor: palette.amber },
                      focusedKey === 'menu:continueTour' && { borderWidth: 2, borderColor: focusRing },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons name="arrow-forward-circle-outline" size={16} color={palette.ink} />
                    <AppText color={palette.ink} size={13} weight="bold">
                      {continueTourLabel}
                    </AppText>
                  </Pressable>
                )}

                {canGuideHere && onGuideHere && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('pet.guideMeHere')}
                    onFocus={() => setFocusedKey('menu:guide')}
                    onBlur={() => setFocusedKey((c) => (c === 'menu:guide' ? null : c))}
                    onPress={onGuideHere}
                    style={({ pressed }) => [
                      styles.actionBtn,
                      styles.inlineBtn,
                      recommendations.length === 0 && !continueTourLabel
                        ? { backgroundColor: palette.amber }
                        : { backgroundColor: chipBg, borderWidth: 1, borderColor: border },
                      focusedKey === 'menu:guide' && { borderWidth: 2, borderColor: focusRing },
                      pressed && { opacity: 0.82 },
                    ]}
                  >
                    <Ionicons
                      name="compass-outline"
                      size={15}
                      color={recommendations.length === 0 && !continueTourLabel ? palette.ink : accentText}
                    />
                    <AppText color={recommendations.length === 0 && !continueTourLabel ? palette.ink : ink} size={13} weight="bold">
                      {t('pet.guideMeHere')}
                    </AppText>
                  </Pressable>
                )}
              </View>
            )}

            {supportEnabled && (
              <View style={[styles.quickAskBox, { borderTopColor: border }]}>
                <View style={styles.quickAskRow}>
                  <TextInput
                    value={quickQuestion}
                    onChangeText={setQuickQuestion}
                    onSubmitEditing={submitQuickAsk}
                    returnKeyType="send"
                    placeholder={t('pet.quickQuestionPlaceholder')}
                    placeholderTextColor={muted}
                    accessibilityLabel={t('pet.quickQuestionLabel')}
                    style={[
                      styles.quickAskInput,
                      { color: ink, backgroundColor: chipBg, borderColor: border, fontFamily: font('regular') },
                    ]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('pet.askButton')}
                    onFocus={() => setFocusedKey('menu:ask')}
                    onBlur={() => setFocusedKey((c) => (c === 'menu:ask' ? null : c))}
                    onPress={submitQuickAsk}
                    style={({ pressed }) => [
                      styles.askSendBtn,
                      { backgroundColor: quickQuestion.trim() ? palette.amber : chipBg, borderColor: border, borderWidth: quickQuestion.trim() ? 0 : 1 },
                      focusedKey === 'menu:ask' && { borderWidth: 2, borderColor: focusRing },
                      pressed && { opacity: 0.82 },
                    ]}
                  >
                    <Ionicons
                      name={quickQuestion.trim() ? 'send' : 'help-buoy-outline'}
                      size={16}
                      color={quickQuestion.trim() ? palette.ink : accentText}
                    />
                  </Pressable>
                </View>
                {onOpenSupportPanel && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('pet.helpSupport')}
                    onFocus={() => setFocusedKey('menu:support')}
                    onBlur={() => setFocusedKey((c) => (c === 'menu:support' ? null : c))}
                    onPress={onOpenSupportPanel}
                    style={({ pressed }) => [
                      styles.supportLinkRow,
                      focusedKey === 'menu:support' && { borderWidth: 1, borderColor: focusRing, borderRadius: 8 },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Ionicons name="help-buoy-outline" size={14} color={accentText} />
                    <AppText color={accentText} size={12} weight="bold">
                      {t('pet.helpSupport')}
                    </AppText>
                  </Pressable>
                )}
              </View>
            )}
          </ScrollView>
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    padding: 14,
    borderRadius: radius.md,
    zIndex: 1000,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  iconClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  scrollBody: { gap: 10, paddingTop: 2, paddingBottom: 2 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionBtn: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  inlineBtn: { flexDirection: 'row', gap: 6 },
  recBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 6,
  },
  recTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 },
  recActionBtn: {
    minHeight: 44,
    marginTop: 2,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  stepBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  interactNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radius.sm,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  quickReplyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  quickReplyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  quickAskBox: {
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 6,
  },
  quickAskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickAskInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 16,
  },
  askSendBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 32,
    alignSelf: 'flex-start',
    paddingHorizontal: 4,
  },
  miniCard: { minHeight: 44, padding: 10, borderRadius: radius.sm },
  catChip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill },
  input: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 16,
  },
});
