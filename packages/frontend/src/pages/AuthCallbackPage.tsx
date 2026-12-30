import { useEffect } from 'preact/hooks';
import { useTranslation } from '../i18n';

export function AuthCallbackPage() {
  const { t } = useTranslation();
  useEffect(() => {
    window.location.replace(`/api/auth/discord/callback${window.location.search}`);
  }, []);

  return (
    <div class="page-container">
      <div class="arc-card">
        <p class="arc-muted">{t('auth.completing')}</p>
      </div>
    </div>
  );
}
