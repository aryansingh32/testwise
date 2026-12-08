import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, ScrollView, Share, View } from 'react-native';
import { Alert } from '../lib/alert';
import { Header } from '../components/Header';
import { AppText, Button, Card, Screen } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { PetAnchor } from '../pet/anchors';
import { PetHelpButton, usePetPage } from '../pet/PetProvider';
import { usePetScrollContainer } from '../pet/scroll';
import { palette } from '../theme/tokens';

export default function Privacy() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null);
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('privacy', 0);
  usePetPage({ route: '/privacy', pageKey: 'privacy', scrollKey: 'privacy' });

  async function exportData() {
    setBusy('export');
    try {
      const data = await api<unknown>('/v1/me/export');
      const json = JSON.stringify(data, null, 2);
      if (Platform.OS === 'web') {
        const blob = new Blob([json], { type: 'application/json' });
        const a = document.createElement('a');
        const url = URL.createObjectURL(blob);
        a.href = url;
        a.download = 'testwise-my-data.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        await Share.share({ message: json, title: 'testwise-my-data.json' });
      }
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function requestDelete() {
    Alert.alert(t('privacy.deleteTitle'), t('privacy.deleteConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('privacy.deleteButton'),
        style: 'destructive',
        onPress: async () => {
          setBusy('delete');
          try {
            const r = await api<{ ticketId: string }>('/v1/me/delete-request', { method: 'POST', body: {} });
            Alert.alert(t('privacy.deleteTitle'), t('privacy.deleteRequested'));
            router.push({ pathname: '/support/[id]', params: { id: r.ticketId } });
          } catch (e) {
            Alert.alert(t('common.error'), e instanceof ApiError ? e.message : String(e));
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  }

  return (
    <Screen>
      <Header title={t('privacy.title')} fallback="/profile" petAnchorId="privacy.overview" right={<PetHelpButton />} />
      <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <PetAnchor id="privacy.controls" style={{ gap: 16 }}>
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Ionicons name="download-outline" size={22} color={palette.blue} /><AppText variant="section">{t('privacy.exportTitle')}</AppText></View>
            <AppText variant="body" prose muted>{t('privacy.exportBody')}</AppText>
            <Button title={t('privacy.exportButton')} variant="secondary" size="md" onPress={exportData} loading={busy === 'export'} />
          </Card>
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Ionicons name="trash-outline" size={22} color={palette.red} /><AppText variant="section">{t('privacy.deleteTitle')}</AppText></View>
            <AppText variant="body" prose muted>{t('privacy.deleteBody')}</AppText>
            <Button title={t('privacy.deleteButton')} variant="secondary" size="md" onPress={requestDelete} loading={busy === 'delete'} />
          </Card>
        </PetAnchor>
      </ScrollView>
    </Screen>
  );
}
