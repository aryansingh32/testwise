import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { PetAnchor } from '../pet/anchors';
import { PetHelpButton, usePetPage } from '../pet/PetProvider';
import { usePetScrollContainer } from '../pet/scroll';
import { AppText, Button, Screen } from '../components/ui';
import { useSession } from '../lib/session';
import { storage } from '../lib/storage';

export default function Join() {
  const { ref } = useLocalSearchParams<{ ref?: string }>();
  const { user, language } = useSession();
  const [busy, setBusy] = useState(false);
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('join', 0);
  usePetPage({ route: '/join', pageKey: 'join', scrollKey: 'join', mode: 'quiet_help_only' });
  const code = typeof ref === 'string' && /^[A-Z0-9]{2,20}$/i.test(ref) ? ref.toUpperCase() : null;
  const hi = language === 'HI';
  async function continueWithCode() {
    setBusy(true);
    try {
      if (code) await storage.set('pending-referral', code);
      router.replace(user ? (user.onboarded ? '/wallet/referral' : '/onboarding') : '/register');
    } finally { setBusy(false); }
  }
  return (
    <Screen>
      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 20 }}
      >
        {user ? <PetHelpButton /> : null}
        <PetAnchor id="join.overview"><AppText variant="page" size={28} weight="extrabold">{hi ? 'Testwise में आपका स्वागत है' : 'You’re invited to Testwise'}</AppText></PetAnchor>
        <AppText size={16}>{hi ? 'अभ्यास करें, साथियों से मुकाबला करें और अपनी प्रगति देखें।' : 'Practise, compete with peers and see your progress.'}</AppText>
        {code && <AppText size={18} weight="bold">{hi ? 'निमंत्रण कोड' : 'Invite code'}: {code}</AppText>}
        <AppText size={14} muted>{hi ? 'कोड की पुष्टि अगले चरण में करें। पुरस्कार मौजूदा नियमों पर निर्भर हैं।' : 'Review the code in the next steps. Rewards depend on the current programme rules.'}</AppText>
        <PetAnchor id="join.continue">
          <Button title={hi ? 'जारी रखें' : 'Continue'} onPress={continueWithCode} loading={busy} />
        </PetAnchor>
      </ScrollView>
    </Screen>
  );
}
