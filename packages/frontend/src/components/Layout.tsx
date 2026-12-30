import type { ComponentChildren } from 'preact';
import arcLogoExtendedWhite from '../../public/assets/arc-logo-extended-white.svg';
import arcLogoGraphicWhite from '../../public/assets/arc-logo-graphic-white.svg';
import { discordAvatarUrl } from '../avatar';
import { useSession } from '../session';

export function Layout({ children }: { children: ComponentChildren }) {
  const { user, logout } = useSession();
  const avatarUrl = user ? discordAvatarUrl(user) : null;

  return (
    <>
      <header class="site-header">
        <a href="/" class="site-header-logo">
          <img src={arcLogoGraphicWhite} alt="ARC Robotics" class="site-logo-graphic" />
          <img src={arcLogoExtendedWhite} alt="ARC Robotics" class="site-logo-extended" />
        </a>
        <nav class="site-header-nav">
          {user ? (
            <div class="nav-user">
              {avatarUrl && (
                <img src={avatarUrl} alt="" class="nav-avatar" width={28} height={28} />
              )}
              <span class="nav-username">{user.username}</span>
              {user.isOperator && <span class="arc-badge arc-badge-operator">Operator</span>}
              {user.isServerDev && <span class="arc-badge arc-badge-server-dev">Server Dev</span>}
              <button
                type="button"
                class="nav-logout-btn"
                onClick={() => {
                  void logout();
                }}
              >
                Sign out
              </button>
            </div>
          ) : (
            <a href="/api/auth/discord" class="nav-login-link">
              Login with Discord
            </a>
          )}
        </nav>
      </header>

      <main>{children}</main>

      <footer>
        <div class="container">
          <p>ARC Robotics · Discord Team Manager</p>
        </div>
      </footer>
    </>
  );
}
