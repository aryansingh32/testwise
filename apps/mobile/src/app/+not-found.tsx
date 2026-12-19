import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Screen, StateView } from '../components/ui';
import { useSession } from '../lib/session';
import { usePetPage } from '../pet/PetProvider';

export default function NotFound() {
  const { t } = useTranslation();
  const { user } = useSession();
  usePetPage({ route: '/+not-found', pageKey: 'not_found', mode: 'blocked' });
  return <Screen><StateView icon="compass-outline" title={t('common.pageNotFound')} action={t(user?.onboarded ? 'common.returnHome' : user ? 'common.returnToSetup' : 'common.returnToSignIn')} onAction={() => router.replace(user?.onboarded ? '/home' : user ? '/onboarding' : '/login')} /></Screen>;
}
