import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, FlatList, Platform, Pressable, StyleSheet, View, type ViewToken } from 'react-native';
import { Float, Glow, Reveal, Sparkle, Spin, useReducedMotion } from '../../components/Depth';
import { useAppWidth } from '../../components/WebShell';
import { AppText, Avatar, Button, Screen, arena } from '../../components/ui';
import { useSession } from '../../lib/session';
import { palette } from '../../theme/tokens';

const SLIDES = [
  { key: '1', title: 'intro.slide1Title', body: 'intro.slide1Body' },
  { key: '2', title: 'intro.slide2Title', body: 'intro.slide2Body' },
  { key: '3', title: 'intro.slide3Title', body: 'intro.slide3Body' },
];

const HERO = 280;

/** Layered hero: ring orbit (depth 1) -> floating subject (depth 3). Decorative, so hidden from screen readers. */
function Hero({ index }: { index: number }) {
  return (
    <View style={styles.hero} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Spin duration={32000} style={[styles.ring, { width: 270, height: 270 }]}>
        <View style={styles.ringDot} />
      </Spin>
      <Spin duration={22000} reverse style={[styles.ring, { width: 190, height: 190, borderColor: 'rgba(245,158,11,0.28)' }]}>
        <View style={[styles.ringDot, { backgroundColor: palette.blue ?? '#60A5FA', top: undefined, bottom: -4 }]} />
      </Spin>

      {index === 0 && (
        <>
          <Float distance={10} duration={3400}><Avatar name="You" size={92} ring={0} /></Float>
          <Float distance={12} duration={4200} delay={300} style={{ position: 'absolute', top: 14, right: 36 }}><Avatar name="Charmie K" size={54} ring={1} /></Float>
          <Float distance={10} duration={3800} delay={700} style={{ position: 'absolute', bottom: 20, left: 30 }}><Avatar name="Rohan D" size={50} ring={3} /></Float>
          <Float distance={14} duration={4600} delay={200} style={{ position: 'absolute', bottom: 56, right: 14 }}><Avatar name="Iram S" size={44} ring={2} /></Float>
          <View style={styles.vs}><AppText weight="extrabold" size={11} color="#0B1530">VS</AppText></View>
        </>
      )}
      {index === 1 && (
        <Float distance={10} rotate={2} duration={4000}>
          <View style={[styles.heroIcon, { backgroundColor: 'rgba(34,197,94,0.14)', borderColor: 'rgba(34,197,94,0.4)' }]}>
            <Ionicons name="shield-checkmark" size={64} color="#22C55E" />
          </View>
        </Float>
      )}
      {index === 2 && (
        <>
          <Float distance={10} rotate={-3} duration={3800} style={{ position: 'absolute', left: 52, top: 70 }}>
            <View style={[styles.glyph, { backgroundColor: palette.amber }]}><AppText weight="extrabold" size={44} color="#FFFFFF">अ</AppText></View>
          </Float>
          <Float distance={12} rotate={3} duration={4400} delay={400} style={{ position: 'absolute', right: 52, top: 110 }}>
            <View style={[styles.glyph, { backgroundColor: '#FFFFFF' }]}><AppText weight="extrabold" size={44} color="#0B1530">A</AppText></View>
          </Float>
        </>
      )}
    </View>
  );
}

export default function Intro() {
  const { t } = useTranslation();
  const width = useAppWidth();
  const { language, setLanguage } = useSession();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    if (viewableItems[0]?.index != null) setIndex(viewableItems[0].index);
  }).current;

  const goNext = () => {
    if (index < SLIDES.length - 1) {
      const nextIndex = index + 1;
      setIndex(nextIndex);
      list.current?.scrollToIndex({ index: nextIndex, animated: !reduced });
    } else {
      router.push('/register');
    }
  };

  return (
    <Screen theme={arena} edges={['top', 'bottom']}>
      {/* depth 0-1: far atmosphere that drifts slower than the slides */}
      <Glow size={340} color="rgba(245,158,11,0.22)" style={{ top: -120, left: -140 }} />
      <Glow size={380} color="rgba(96,165,250,0.2)" style={{ bottom: 80, right: -170 }} />
      {/* depth 5: foreground sparkles */}
      <Sparkle left="12%" top="18%" delay={0} color="#FCD34D" />
      <Sparkle left="82%" top="26%" delay={500} size={5} />
      <Sparkle left="70%" top="12%" delay={900} size={4} color="#93C5FD" />
      <Sparkle left="22%" top="52%" delay={1300} size={5} />

      <View style={styles.top}>
        <AppText weight="extrabold" size={22} color="#FFFFFF" accessibilityRole="header">
          Test<AppText weight="extrabold" size={22} color={palette.amber}>wise</AppText>
        </AppText>
        <Pressable onPress={() => setLanguage(language === 'EN' ? 'HI' : 'EN')} style={styles.lang} accessibilityRole="button" hitSlop={6}>
          <Ionicons name="language" size={16} color="#FFFFFF" />
          <AppText weight="bold" size={13} color="#FFFFFF">{language === 'EN' ? 'हिन्दी' : 'English'}</AppText>
        </Pressable>
      </View>

      <Animated.FlatList
        ref={list as never}
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(s) => s.key}
        style={{ flex: 1 }}
        contentContainerStyle={{ alignItems: 'center' }}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: Platform.OS !== 'web' })}
        renderItem={({ item, index: i }) => {
          // Parallax: the hero slides at ~0.45x, the text at 1x, so layers separate as you swipe.
          const range = [(i - 1) * width, i * width, (i + 1) * width];
          const heroX = reduced ? 0 : scrollX.interpolate({ inputRange: range, outputRange: [-width * 0.45, 0, width * 0.45], extrapolate: 'clamp' });
          const fade = scrollX.interpolate({ inputRange: range, outputRange: [0, 1, 0], extrapolate: 'clamp' });
          return (
            <View style={{ width, paddingHorizontal: 28, justifyContent: 'center' }}>
              <Animated.View style={{ opacity: fade, transform: [{ translateX: heroX }] }}>
                <Hero index={i} />
              </Animated.View>
              <Reveal trigger={index === i ? i : null} delay={120} from={16}>
                <AppText weight="extrabold" size={30} color="#FFFFFF" style={styles.title} accessibilityRole="header">
                  {t(item.title)}
                </AppText>
              </Reveal>
              <Reveal trigger={index === i ? i : null} delay={260} from={14}>
                <AppText size={16} color="rgba(255,255,255,0.74)" style={styles.body}>
                  {t(item.body)}
                </AppText>
              </Reveal>
            </View>
          );
        }}
      />

      <View style={styles.dots} accessibilityRole="progressbar" accessibilityLabel={`${index + 1} / ${SLIDES.length}`}>
        {SLIDES.map((s, i) => (
          <View key={s.key} style={[styles.dot, i === index && styles.dotActive]} />
        ))}
      </View>

      <View style={styles.actions}>
        <Button title={index < SLIDES.length - 1 ? t('common.continue') : t('intro.getStarted')} onPress={goNext} />
        <Button title={t('intro.haveAccount')} variant="ghost" onPress={() => router.push('/login')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingTop: 8 },
  lang: { flexDirection: 'row', gap: 6, alignItems: 'center', minHeight: 44, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 14, borderRadius: 999 },
  hero: { height: HERO, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderRadius: 999, borderWidth: 1, borderColor: 'rgba(96,165,250,0.3)' },
  ringDot: { position: 'absolute', top: -4, left: '50%', width: 8, height: 8, borderRadius: 4, marginLeft: -4, backgroundColor: palette.amber },
  vs: { position: 'absolute', alignSelf: 'center', top: HERO / 2 + 40, backgroundColor: palette.amber, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  heroIcon: { width: 132, height: 132, borderRadius: 66, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  glyph: { width: 96, height: 96, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  title: { textAlign: 'center', marginTop: 24 },
  body: { textAlign: 'center', marginTop: 10, maxWidth: 420, alignSelf: 'center' },
  dots: { flexDirection: 'row', gap: 6, justifyContent: 'center', marginVertical: 20 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)' },
  dotActive: { width: 26, backgroundColor: palette.amber },
  actions: { paddingHorizontal: 24, gap: 8, paddingBottom: 12, width: '100%', maxWidth: 520, alignSelf: 'center' },
});
