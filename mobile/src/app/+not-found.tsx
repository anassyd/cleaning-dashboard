import { Link } from 'expo-router';
import { EmptyState, Screen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { spacing } from '@/theme/tokens';

export default function NotFound() {
  const { t } = useT();
  return (
    <Screen>
      <EmptyState icon="warning" title={t('root.notFound')} message={t('root.notFoundMessage')} />
      <Link href="/" style={{ alignSelf: 'center', padding: spacing.lg }}>
        {t('root.goRooms')}
      </Link>
    </Screen>
  );
}
