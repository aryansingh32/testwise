import { Ionicons } from '@expo/vector-icons';
import type { TicketDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { DetailState, Header } from '../../components/Header';
import { AppText, Screen, useFont } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { palette, radius } from '../../theme/tokens';

export default function Ticket() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { language } = useSession();
  const font = useFont();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('support-ticket', 0);
  usePetPage({ route: `/support/${id ?? ''}`, pageKey: 'support_ticket', scrollKey: 'support-ticket' });
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const { data: tk, error, isLoading, refetch } = useQuery({ queryKey: ['ticket', id], queryFn: () => api<TicketDto>(`/v1/me/tickets/${id}`), staleTime: 5_000, refetchInterval: 15_000 });

  async function send() {
    if (busy || !reply.trim()) return;
    setBusy(true);
    setSendError(null);
    try {
      await api(`/v1/me/tickets/${id}/reply`, { method: 'POST', body: { body: reply.trim() } });
      setReply('');
      void refetch();
    } catch (error) {
      setSendError(error instanceof ApiError ? error.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  if (isLoading || error || !tk) return <DetailState title={t('support.title')} fallback="/support" loading={isLoading} error={error} onRetry={refetch} petAnchorId="support-ticket.overview" right={<PetHelpButton />} />;
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={tk.subject} fallback="/support" petAnchorId="support-ticket.overview" right={<PetHelpButton />} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} contentContainerStyle={{ padding: 20, gap: 10, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
          <PetAnchor id="support-ticket.thread" style={{ gap: 10 }}>
            <AppText size={12} muted>{t(`support.categories.${tk.category}`)} · {t(`support.status.${tk.status}`)}</AppText>
            {tk.messages.map((m) => (
              <View key={m.id} style={[styles.bubble, m.fromAdmin ? styles.admin : styles.mine]}>
                {m.fromAdmin && <AppText weight="bold" size={11} color={palette.blue}>{t('support.team')}</AppText>}
                <AppText variant="body" prose>{m.body}</AppText>
                <AppText size={10} color="#9CA3AF" style={{ marginTop: 4 }}>{formatDateTime(m.createdAt, language)}</AppText>
              </View>
            ))}
          </PetAnchor>
        </ScrollView>
        {sendError && <AppText accessibilityRole="alert" size={13} color="#B91C1C" style={{ paddingHorizontal: 16, paddingVertical: 8 }}>{sendError}</AppText>}
        <PetAnchor id="support-ticket.reply">
          <View style={styles.composer}>
            <TextInput value={reply} onChangeText={setReply} placeholder={t('support.reply')} accessibilityLabel={t('support.reply')} placeholderTextColor="#6B7280" multiline style={{ flex: 1, fontFamily: font('medium'), fontSize: 16, color: palette.ink, minHeight: 44, maxHeight: 120, padding: 10, backgroundColor: '#F6F7F9', borderRadius: 12 }} />
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: !reply.trim() || busy, busy }} onPress={send} disabled={!reply.trim() || busy} style={[styles.send, (!reply.trim() || busy) && { opacity: 0.4 }]} accessibilityLabel={t('support.send')}>
              <Ionicons name="send" size={18} color={palette.ink} />
            </Pressable>
          </View>
        </PetAnchor>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  bubble: { padding: 12, borderRadius: radius.md, maxWidth: '85%' },
  mine: { alignSelf: 'flex-end', backgroundColor: '#FFF7E6' },
  admin: { alignSelf: 'flex-start', backgroundColor: '#F3F4F6' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12, borderTopWidth: 1, borderTopColor: '#F1F2F4' },
  send: { width: 48, height: 48, borderRadius: 14, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
});
