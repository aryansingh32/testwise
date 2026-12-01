import { Ionicons } from '@expo/vector-icons';
import type { PetContextDto, PetTutorial } from '@testwise/shared';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { AppText, useFont } from '../components/ui';
import { arena, light, palette, semanticColor } from '../theme/tokens';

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
};

export type PetMenuItem = {
  id: string;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  badge?: string;
  onPress: () => void;
};

export type SupportTicketPayload = {
  category: 'GENERAL' | 'TECHNICAL' | 'PAYMENT' | 'RESULT_APPEAL' | 'ACCOUNT';
  subject: string;
  message: string;
};

const SUPPORT_CATEGORIES: { key: SupportTicketPayload['category']; en: string; hi: string }[] = [
  { key: 'GENERAL', en: 'General', hi: 'सामान्य' },
  { key: 'TECHNICAL', en: 'Technical', hi: 'तकनीकी' },
  { key: 'PAYMENT', en: 'Payment', hi: 'भुगतान' },
  { key: 'RESULT_APPEAL', en: 'Result', hi: 'परिणाम' },
  { key: 'ACCOUNT', en: 'Account', hi: 'खाता' },
];

export function PetBubble({
  hi,
  dark,
  width,
  petSize,
  bubbleLeft,
  bubbleY,
  tail,
  currentRoute,
  onLayoutHeight,
  tutorial,
  targetOffscreen,
  onScrollToTutorial,
  onNextTutorial,
  onDismissTutorial,
  onSkipTutorialTour,
  messageCard,
  onCloseMessage,
  menuOpen,
  petName,
  menuHeaderNote,
  menuItems,
  paused,
  quietMotion,
  onTogglePause,
  onToggleQuiet,
  onReplayGuide,
  onOpenSettings,
  onHide,
  onCloseMenu,
  supportOpen,
  supportContext,
  supportBusy,
  supportError,
  supportSuccessId,
  onSubmitSupport,
  onOpenSupportPage,
  onOpenTicket,
  onCloseSupport,
}: {
  hi: boolean;
  dark: boolean;
  width: number;
  petSize: number;
  bubbleLeft: number;
  bubbleY: number;
  tail: 'bottom' | 'top' | 'left' | 'right';
  currentRoute: string;
  onLayoutHeight: (h: number) => void;
  tutorial: PetTutorial | null;
  targetOffscreen: boolean;
  onScrollToTutorial: () => void;
  onNextTutorial: () => void;
  onDismissTutorial: () => void;
  onSkipTutorialTour?: () => void;
  messageCard: PetMessageCard | null;
  onCloseMessage: () => void;
  menuOpen: boolean;
  petName: string;
  menuHeaderNote?: string;
  menuItems: PetMenuItem[];
  paused: boolean;
  quietMotion: boolean;
  onTogglePause: () => void;
  onToggleQuiet: () => void;
  onReplayGuide: () => void;
  onOpenSettings: () => void;
  onHide: () => void;
  onCloseMenu: () => void;
  supportOpen: boolean;
  supportContext: PetContextDto['support'] | null;
  supportBusy: boolean;
  supportError: string | null;
  supportSuccessId: string | null;
  onSubmitSupport: (payload: SupportTicketPayload) => void;
  onOpenSupportPage: () => void;
  onOpenTicket: (id: string) => void;
  onCloseSupport: () => void;
}) {
  const font = useFont();
  const [moreOpen, setMoreOpen] = useState(false);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [supportView, setSupportView] = useState<'overview' | 'compose' | 'confirm'>('overview');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);
  const [category, setCategory] = useState<SupportTicketPayload['category']>('GENERAL');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const handleCloseSupport = () => {
    setSupportView('overview');
    onCloseSupport();
  };

  const [appear] = useState(() => new Animated.Value(quietMotion ? 1 : 0));
  useEffect(() => {
    if (quietMotion) {
      appear.setValue(1);
      return;
    }
    appear.setValue(0);
    Animated.timing(appear, {
      toValue: 1,
      duration: 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    }).start();
  }, [appear, quietMotion, tutorial?.id, messageCard?.text, menuOpen, supportOpen]);

  const theme = dark ? arena : light;
  const bg = theme.surface;
  const border = theme.border;
  const ink = theme.text;
  const muted = theme.textMuted;
  const dangerText = dark ? theme.danger : semanticColor.dangerText;
  const focusRing = dark ? arena.primary : semanticColor.focus;
  const chipBg = theme.surfaceAlt;
  const accentText = dark ? palette.amber : semanticColor.actionText;

  const lineHeight = hi ? 22 : 19;

  const tailStyle = (() => {
    const base = {
      position: 'absolute' as const,
      width: 10,
      height: 10,
      backgroundColor: bg,
      borderColor: border,
      transform: [{ rotate: '45deg' }],
    };
    const horizCenter = Math.max(16, Math.min(width - 28, petSize / 2 - bubbleLeft - 5));
    if (tail === 'bottom') {
      return { ...base, left: horizCenter, bottom: -5, borderRightWidth: 1, borderBottomWidth: 1 };
    }
    if (tail === 'top') {
      return { ...base, left: horizCenter, top: -5, borderLeftWidth: 1, borderTopWidth: 1 };
    }
    if (tail === 'right') {
      return { ...base, right: -5, top: 22, borderRightWidth: 1, borderTopWidth: 1 };
    }
    return { ...base, left: -5, top: 22, borderLeftWidth: 1, borderBottomWidth: 1 };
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
        primary && { backgroundColor: palette.amber },
        !primary && { backgroundColor: chipBg },
        focusedKey === `btn:${label}` && { borderWidth: 2, borderColor: focusRing },
        disabled && { opacity: 0.45 },
        pressed && !disabled && { opacity: 0.8 },
      ]}
    >
      <AppText color={primary ? palette.ink : ink} size={13} weight="bold" style={{ lineHeight: hi ? 20 : 18 }}>
        {label}
      </AppText>
    </Pressable>
  );

  return (
    <Animated.View
      onLayout={(e) => onLayoutHeight(e.nativeEvent.layout.height)}
      testID="pet-speech"
      nativeID="pet-speech"
      accessibilityViewIsModal={Boolean(menuOpen || supportOpen)}
      accessibilityLiveRegion="polite"
      style={{
        position: 'absolute',
        left: bubbleLeft,
        top: bubbleY,
        width,
        padding: 12,
        borderRadius: 14,
        backgroundColor: bg,
        borderWidth: 1,
        borderColor: border,
        boxShadow: '0 12px 32px rgba(15,23,42,0.18)',
        opacity: 1,
        transform: [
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
      }}
    >
      <View pointerEvents="none" style={tailStyle} />

      {Boolean(tutorial) && tutorial && (
        <View style={{ gap: 8 }}>
          <AppText color={ink} size={13} weight="medium" style={{ lineHeight }}>
            {hi ? tutorial.hi : tutorial.en}
          </AppText>
          {tutorial.completion === 'interact' && (
            <View style={{ backgroundColor: chipBg, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6, borderLeftWidth: 3, borderLeftColor: accentText }}>
              <AppText color={accentText} size={12} weight="bold" style={{ lineHeight: hi ? 19 : 17 }}>
                {hi ? 'पूरा करने के लिए हाइलाइट किए गए हिस्से पर टैप करें।' : 'Tap the highlighted item on screen to complete this step.'}
              </AppText>
            </View>
          )}
          {targetOffscreen && (
            <AppText color={muted} size={12} style={{ lineHeight: hi ? 19 : 17 }}>
              {hi ? 'यह विकल्प अभी दृश्य क्षेत्र से नीचे है। आपकी अनुमति से वहाँ स्क्रॉल कर सकते हैं।' : 'This option sits further down the page. You can choose to scroll to it.'}
            </AppText>
          )}
          <View style={styles.btnRow}>
            {targetOffscreen &&
              actionBtn(hi ? 'वहाँ दिखाएँ' : 'Show me', onScrollToTutorial, tutorial.completion === 'interact')}
            {tutorial.completion === 'acknowledge' && actionBtn(hi ? 'समझ गया' : 'Got it', onNextTutorial, true)}
            {actionBtn(hi ? 'बंद करें' : 'Dismiss', onDismissTutorial, false)}
            {Boolean(tutorial.next && onSkipTutorialTour) &&
              actionBtn(hi ? 'गाइड छोड़ें' : 'Skip tour', onSkipTutorialTour!, false)}
          </View>
        </View>
      )}

      {Boolean(messageCard) && messageCard && (
        <View style={{ gap: 8 }}>
          <AppText color={ink} size={13} weight="medium" style={{ lineHeight }}>
            {messageCard.text}
          </AppText>
          <View style={styles.btnRow}>
            {messageCard.scrollLabel && messageCard.onScroll && actionBtn(messageCard.scrollLabel, messageCard.onScroll, true)}
            {messageCard.actionLabel && messageCard.onAction && actionBtn(messageCard.actionLabel, messageCard.onAction, !messageCard.scrollLabel)}
            {messageCard.secondaryActionLabel && messageCard.onSecondaryAction && actionBtn(messageCard.secondaryActionLabel, messageCard.onSecondaryAction, false)}
            {messageCard.copyLabel && messageCard.onCopy && actionBtn(messageCard.copyLabel, messageCard.onCopy, false)}
            {messageCard.shareLabel && messageCard.onShare && actionBtn(messageCard.shareLabel, messageCard.onShare, false)}
            {messageCard.skipLabel && messageCard.onSkip
              ? actionBtn(messageCard.skipLabel, messageCard.onSkip)
              : actionBtn(hi ? 'बंद करें' : 'Close', onCloseMessage)}
          </View>
        </View>
      )}

      {supportOpen && (
        <View style={{ gap: 8 }} testID="pet-support-panel">
          <View style={styles.headerRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
              <Ionicons name="help-buoy-outline" size={16} color={palette.amber} />
              <AppText color={ink} size={13} weight="extrabold" numberOfLines={1} style={{ flexShrink: 1 }}>
                {hi ? 'सहायता और समर्थन' : 'Support & Help'}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={hi ? 'सहायता बंद करें' : 'Close support'}
              onPress={handleCloseSupport}
              style={styles.iconClose}
            >
              <Ionicons name="close" size={16} color={muted} />
            </Pressable>
          </View>

          {supportSuccessId ? (
            <View style={{ gap: 8 }}>
              <AppText color={ink} size={13} style={{ lineHeight }}>
                {hi
                  ? 'आपका सहायता अनुरोध सहेज लिया गया है। हमारी टीम जल्द जवाब देगी।'
                  : 'Your support ticket has been created. Our team will respond there.'}
              </AppText>
              <View style={styles.btnRow}>
                {actionBtn(hi ? 'टिकट देखें' : 'Open ticket', () => {
                  setSupportView('overview');
                  onOpenTicket(supportSuccessId);
                }, true)}
                {actionBtn(hi ? 'बंद करें' : 'Close', handleCloseSupport)}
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
                    { backgroundColor: chipBg },
                    focusedKey === 'support:ticket' && { borderWidth: 2, borderColor: focusRing },
                  ]}
                >
                  <AppText color={ink} size={13} weight="bold" numberOfLines={1}>
                    {supportContext.latestTicket.subject}
                  </AppText>
                  <AppText color={muted} size={12}>
                    {hi ? 'ताज़ा टिकट स्थिति:' : 'Latest ticket:'} {supportContext.latestTicket.status}
                  </AppText>
                </Pressable>
              )}

              {!!supportContext?.faqs?.length && (
                <View style={{ gap: 6 }}>
                  {supportContext.faqs.slice(0, 2).map((faq) => {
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
                          { backgroundColor: chipBg },
                          focusedKey === `faq:${faq.id}` && { borderWidth: 2, borderColor: focusRing },
                        ]}
                      >
                        <AppText color={ink} size={12} weight="semibold" style={{ lineHeight: hi ? 19 : 17 }}>
                          {hi ? faq.questionHi || faq.questionEn : faq.questionEn}
                        </AppText>
                        {expanded && (
                          <AppText color={muted} size={12} style={{ marginTop: 4, lineHeight: hi ? 19 : 17 }}>
                            {hi ? faq.answerHi || faq.answerEn : faq.answerEn}
                          </AppText>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {supportContext && (
                <AppText color={muted} size={12} style={{ lineHeight: hi ? 18 : 16 }}>
                  {supportContext.contactEmail} · {hi ? supportContext.hoursHi : supportContext.hoursEn}
                </AppText>
              )}

              <View style={styles.btnRow}>
                {supportContext?.ticketsEnabled !== false &&
                  actionBtn(hi ? 'अनुरोध लिखें' : 'Contact support', () => {
                    if (!subject.trim()) {
                      setSubject(hi ? `${currentRoute} पर सहायता` : `Help on ${currentRoute}`);
                    }
                    setSupportView('compose');
                  }, true)}
                {actionBtn(hi ? 'सहायता पेज' : 'All FAQs', onOpenSupportPage)}
              </View>
            </View>
          ) : supportView === 'compose' ? (
            <View style={{ gap: 8 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {SUPPORT_CATEGORIES.map((c) => (
                  <Pressable
                    key={c.key}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: category === c.key }}
                    onFocus={() => setFocusedKey(`cat:${c.key}`)}
                    onBlur={() => setFocusedKey((cf) => (cf === `cat:${c.key}` ? null : cf))}
                    onPress={() => setCategory(c.key)}
                    style={[
                      styles.catChip,
                      { backgroundColor: category === c.key ? palette.amber : chipBg },
                      focusedKey === `cat:${c.key}` && { borderWidth: 2, borderColor: focusRing },
                    ]}
                  >
                    <AppText size={12} weight="bold" color={category === c.key ? palette.ink : ink}>
                      {hi ? c.hi : c.en}
                    </AppText>
                  </Pressable>
                ))}
              </ScrollView>
              <TextInput
                value={subject}
                onChangeText={setSubject}
                placeholder={hi ? 'विषय (कम से कम 3 अक्षर)' : 'Subject (min 3 chars)'}
                placeholderTextColor={muted}
                accessibilityLabel={hi ? 'सहायता विषय' : 'Support subject'}
                style={[styles.input, { color: ink, borderColor: border, fontFamily: font('medium') }]}
              />
              <TextInput
                value={body}
                onChangeText={setBody}
                multiline
                placeholder={hi ? 'अपनी समस्या लिखें (पासवर्ड न लिखें)' : 'Describe your issue (no passwords)'}
                placeholderTextColor={muted}
                accessibilityLabel={hi ? 'सहायता विवरण' : 'Support message'}
                style={[styles.input, { color: ink, borderColor: border, minHeight: 66, textAlignVertical: 'top', fontFamily: font('regular') }]}
              />
              {supportError && (
                <AppText size={12} color={dangerText}>
                  {supportError}
                </AppText>
              )}
              <View style={styles.btnRow}>
                {actionBtn(
                  hi ? 'समीक्षा करें' : 'Review',
                  () => setSupportView('confirm'),
                  true,
                  subject.trim().length < 3 || body.trim().length < 3,
                )}
                {actionBtn(hi ? 'वापस' : 'Back', () => setSupportView('overview'))}
              </View>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              <AppText color={muted} size={12} weight="bold">
                {hi ? 'भेजने से पहले विवरण जाँचें:' : 'Confirm before sending:'}
              </AppText>
              <View style={[styles.miniCard, { backgroundColor: chipBg }]}>
                <AppText color={ink} size={12} weight="bold" style={{ lineHeight: hi ? 19 : 17 }}>
                  {SUPPORT_CATEGORIES.find((c) => c.key === category)?.[hi ? 'hi' : 'en']} · {subject.trim()}
                </AppText>
                <AppText color={muted} size={12} style={{ marginTop: 4, lineHeight: hi ? 19 : 17 }} numberOfLines={4}>
                  {body.trim()}
                </AppText>
                <AppText color={muted} size={12} style={{ marginTop: 4 }}>
                  {hi ? 'संदर्भ:' : 'Context:'} {currentRoute}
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
                    hi ? 'पुष्टि कर भेजें' : 'Confirm & send',
                    () =>
                      onSubmitSupport({
                        category,
                        subject: subject.trim(),
                        message: `${body.trim()}\n[Screen: ${currentRoute}]`,
                      }),
                    true,
                  )
                )}
                {actionBtn(hi ? 'सुधारें' : 'Edit', () => setSupportView('compose'), false, supportBusy)}
              </View>
            </View>
          )}
        </View>
      )}

      {menuOpen && (
        <View style={{ gap: 6 }}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText color={ink} size={13} weight="extrabold" numberOfLines={1}>
                {petName} · {hi ? 'मदद मेनू' : 'Quick Assistant'}
              </AppText>
              {Boolean(menuHeaderNote) && (
                <AppText color={muted} size={12} weight="semibold" numberOfLines={1}>
                  {menuHeaderNote}
                </AppText>
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={hi ? 'बंद करें' : 'Close menu'}
              onFocus={() => setFocusedKey('menu:close')}
              onBlur={() => setFocusedKey((c) => (c === 'menu:close' ? null : c))}
              onPress={onCloseMenu}
              style={[styles.iconClose, focusedKey === 'menu:close' && { borderWidth: 2, borderColor: focusRing }]}
            >
              <Ionicons name="close" size={16} color={muted} />
            </Pressable>
          </View>

          <View style={{ gap: 4 }}>
            {menuItems.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onFocus={() => setFocusedKey(`menu:${item.id}`)}
                onBlur={() => setFocusedKey((c) => (c === `menu:${item.id}` ? null : c))}
                onPress={item.onPress}
                style={({ pressed }) => [
                  styles.menuItem,
                  { backgroundColor: chipBg },
                  focusedKey === `menu:${item.id}` && { borderWidth: 2, borderColor: focusRing },
                  pressed && { opacity: 0.75 },
                ]}
              >
                <Ionicons name={item.icon} size={15} color={accentText} />
                <AppText color={ink} size={13} weight="semibold" style={{ flex: 1, minWidth: 0, lineHeight: hi ? 20 : 18 }}>
                  {item.label}
                </AppText>
                {Boolean(item.badge) && (
                  <View style={styles.badgePill}>
                    <AppText size={11} weight="extrabold" color={palette.ink}>
                      {item.badge}
                    </AppText>
                  </View>
                )}
              </Pressable>
            ))}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: moreOpen }}
            onFocus={() => setFocusedKey('menu:more')}
            onBlur={() => setFocusedKey((c) => (c === 'menu:more' ? null : c))}
            onPress={() => setMoreOpen((v) => !v)}
            style={[
              styles.moreToggle,
              { borderTopWidth: 1, borderTopColor: border },
              focusedKey === 'menu:more' && { borderWidth: 2, borderColor: focusRing, borderRadius: 10 },
            ]}
          >
            <AppText color={muted} size={12} weight="bold">
              {moreOpen ? (hi ? 'कम विकल्प' : 'Fewer controls') : hi ? 'गाइड और सेटिंग्स' : 'Guide & companion controls'}
            </AppText>
            <Ionicons name={moreOpen ? 'chevron-up' : 'chevron-down'} size={14} color={muted} />
          </Pressable>

          {moreOpen && (
            <View style={styles.btnRow}>
              {actionBtn(hi ? 'शुरुआती गाइड' : 'Replay guide', onReplayGuide)}
              {actionBtn(paused ? (hi ? 'चलाएँ' : 'Resume') : hi ? 'रोकें' : 'Pause', onTogglePause)}
              {actionBtn(quietMotion ? (hi ? 'मोशन चालू' : 'Motion on') : hi ? 'शांत मोड' : 'Reduce motion', onToggleQuiet)}
              {actionBtn(hi ? 'सेटिंग्स' : 'Settings', onOpenSettings)}
              {actionBtn(hi ? 'छिपाएँ' : 'Hide companion', onHide)}
            </View>
          )}
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  iconClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  actionBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  badgePill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: palette.amber,
  },
  moreToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    marginTop: 2,
    paddingHorizontal: 4,
    paddingTop: 8,
  },
  miniCard: { minHeight: 44, padding: 8, borderRadius: 10 },
  catChip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 16,
  },
});
