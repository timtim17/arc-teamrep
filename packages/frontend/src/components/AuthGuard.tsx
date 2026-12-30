import type { ComponentChildren } from 'preact';
import { useTranslation } from '../i18n';
import { useSession } from '../session';

export function AuthGuard({ children }: { children: ComponentChildren }) {
  const { loading, user } = useSession();
  const { t } = useTranslation();

  if (loading) {
    return (
      <div class="arc-card">
        <p class="arc-muted">{t('auth.checking')}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div class="arc-card">
        <h2>{t('auth.required')}</h2>
        <p class="arc-muted">{t('auth.requiredBody')}</p>
        <a href="/api/auth/discord" class="arc-btn arc-btn-primary">
          {t('common.loginWithDiscord')}
        </a>
      </div>
    );
  }

  return <>{children}</>;
}
