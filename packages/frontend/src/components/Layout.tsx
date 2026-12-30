import type { ComponentChildren } from 'preact';
import arcLogoExtendedWhite from '../../public/assets/arc-logo-extended-white.svg';
import arcLogoGraphicWhite from '../../public/assets/arc-logo-graphic-white.svg';
import { discordAvatarUrl } from '../avatar';
import { useTranslation } from '../i18n';
import { useSession } from '../session';
import { LanguageSwitcher } from './LanguageSwitcher';

export function Layout({ children }: { children: ComponentChildren }) {
  const { user, logout } = useSession();
  const { t, locale } = useTranslation();
  const avatarUrl = user ? discordAvatarUrl(user) : null;

  return (
    <>
      <header class="site-header">
        <a href="/" class="site-header-logo">
          <img src={arcLogoGraphicWhite} alt="ARC Robotics" class="site-logo-graphic" />
          <img src={arcLogoExtendedWhite} alt="ARC Robotics" class="site-logo-extended" />
        </a>
        <nav class="site-header-nav">
          <LanguageSwitcher />
          {user ? (
            <div class="nav-user">
              {avatarUrl && (
                <img src={avatarUrl} alt="" class="nav-avatar" width={28} height={28} />
              )}
              <span class="nav-username">{user.username}</span>
              {user.isOperator && (
                <span class="arc-badge arc-badge-operator">{t('common.operator')}</span>
              )}
              {user.isServerDev && (
                <span class="arc-badge arc-badge-server-dev">{t('common.serverDev')}</span>
              )}
              <button
                type="button"
                class="nav-logout-btn"
                onClick={() => {
                  void logout();
                }}
              >
                {t('nav.signOut')}
              </button>
            </div>
          ) : (
            <a href="/api/auth/discord" class="nav-login-link">
              {t('common.loginWithDiscord')}
            </a>
          )}
        </nav>
      </header>

      {locale !== 'en' && (
        <div id="translation-disclaimer" class="translation-notice" role="note">
          {t('nav.translationDisclaimer')}
        </div>
      )}

      <main>{children}</main>

      <footer>
        <div class="container">
          <p>{t('footer.tagline')}</p>
        </div>
      </footer>
    </>
  );
}
