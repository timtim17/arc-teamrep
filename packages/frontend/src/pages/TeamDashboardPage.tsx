import { useParams } from 'wouter-preact';
import { AuthGuard } from '../components/AuthGuard';
import TeamStatus from '../components/TeamStatus';
import { useTranslation } from '../i18n';

export function TeamDashboardPage() {
  const params = useParams<{ key: string }>();
  const teamKey = params.key ?? '';
  const { t } = useTranslation();

  return (
    <div class="page-container">
      <a href="/" class="back-link">
        &larr; {t('common.backHome')}
      </a>
      <AuthGuard>
        <TeamStatus teamKey={teamKey} />
      </AuthGuard>
    </div>
  );
}
