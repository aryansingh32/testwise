import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';
import { BattleResultView } from '../../../components/compete/BattleResultView';
import { Header } from '../../../components/Header';
import { Screen } from '../../../components/ui';
import { PetHelpButton, usePetPage } from '../../../pet/PetProvider';
import { usePetScrollContainer } from '../../../pet/scroll';
import { light } from '../../../theme/tokens';

export default function DuelResultDetailScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('duel-result', 0);

  usePetPage({
    route: '/duels/result/:id',
    pageKey: 'duel_result',
    scrollKey: 'duel-result',
  });

  return (
    <Screen theme={light}>
      <Header
        title={t('compete.activity.reviewDetails')}
        fallback="/arena"
        petAnchorId="compete.weak_topic"
        right={<PetHelpButton />}
      />
      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        contentContainerStyle={{
          padding: 18,
          paddingBottom: 112,
          maxWidth: 820,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        <BattleResultView
          duelId={String(id ?? '')}
          theme={light}
          onBack={() => (router.canGoBack() ? router.back() : router.replace('/arena'))}
        />
      </ScrollView>
    </Screen>
  );
}
