import { useEffect } from 'preact/hooks';
import MockLogin from '../components/MockLogin';
import { useTranslation } from '../i18n';
import { useSession } from '../session';

export function MockLoginPage() {
  const { loading, discordApiMode } = useSession();
  const { t } = useTranslation();

  useEffect(() => {
    if (!loading && discordApiMode !== 'mock') {
      window.location.href = '/api/auth/discord';
    }
  }, [loading, discordApiMode]);

  return (
    <div class="page-container">
      <a href="/" class="back-link">
        &larr; {t('common.backHome')}
      </a>
      {loading ? (
        <div class="arc-card">
          <p class="arc-muted">{t('common.loading')}</p>
        </div>
      ) : discordApiMode === 'mock' ? (
        <MockLogin />
      ) : (
        <div class="arc-card">
          <p class="arc-muted">{t('mock.disabled')}</p>
        </div>
      )}
    </div>
  );
}
