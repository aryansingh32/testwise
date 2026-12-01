import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Screen, StateView } from '../components/ui';
import { useSession } from '../lib/session';

export default function NotFound() {
  const { t } = useTranslation();
  const { user } = useSession();
  return <Screen><StateView icon="compass-outline" title={t('common.pageNotFound')} action={t('common.back')} onAction={() => router.replace(user?.onboarded ? '/home' : user ? '/onboarding' : '/intro')} /></Screen>;
}
