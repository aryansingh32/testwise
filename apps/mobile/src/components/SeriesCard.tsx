import { Ionicons } from '@expo/vector-icons';
import { type SeriesCardDto } from '@testwise/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useLocalized } from '../lib/format';
import { palette, radius } from '../theme/tokens';
import { AppText, Pill } from './ui';
import { useCoinPrice } from './Wallet';

export function SeriesCard({ s }: { s: SeriesCardDto }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const price = useCoinPrice();
  return (
    <Pressable onPress={() => router.push({ pathname: '/series/[slug]', params: { slug: s.slug } })} style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]} accessibilityRole="button">
      <View style={[styles.cover, { backgroundColor: s.color || palette.amber }]}>
        {s.imageUrl ? (
          <>
            <Image source={{ uri: s.imageUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(15, 23, 42, 0.55)' }]} />
          </>
        ) : (
          <View style={styles.coverCircle} />
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, zIndex: 1 }}>
          {s.badgeEn && <Pill label={L(s.badgeEn, s.badgeHi) ?? ''} color="rgba(255,255,255,0.3)" />}
          {s.enrolled && <Pill label={t('store.enrolled')} color={palette.green} icon="checkmark" />}
        </View>
        <AppText variant="section" color="#FFFFFF" numberOfLines={2} style={{ marginTop: 'auto', zIndex: 1, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } }}>
          {L(s.titleEn, s.titleHi)}
        </AppText>
      </View>
      <View style={styles.cardBody}>
        <View style={{ flex: 1 }}>
          <AppText size={12} muted>{[s.examName ? L(s.examName.en, s.examName.hi) : null, t('store.tests', { count: s.testCount })].filter(Boolean).join(' · ')}</AppText>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            <AppText variant="metric" size={20}>{s.pricePaise ? price(s.pricePaise) : t('common.free')}</AppText>
            {s.mrpPaise && s.mrpPaise > s.pricePaise ? <AppText size={12} color="#6B7280" style={{ textDecorationLine: 'line-through' }}>{price(s.mrpPaise)}</AppText> : null}
          </View>
        </View>
        <Ionicons name="arrow-forward-circle" size={32} color={palette.amber} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5E7EB' },
  cover: { minHeight: 128, padding: 16, overflow: 'hidden' },
  coverCircle: { position: 'absolute', right: -40, top: -40, width: 170, height: 170, borderRadius: 85, backgroundColor: 'rgba(255,255,255,0.15)' },
  cardBody: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
});
