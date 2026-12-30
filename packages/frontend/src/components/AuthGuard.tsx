import type { ComponentChildren } from 'preact';
import { useSession } from '../session';

export function AuthGuard({ children }: { children: ComponentChildren }) {
  const { loading, user } = useSession();

  if (loading) {
    return (
      <div class="arc-card">
        <p class="arc-muted">Checking your session...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div class="arc-card">
        <h2>Authentication Required</h2>
        <p class="arc-muted">
          Please sign in with your Discord account to access this page.
        </p>
        <a href="/api/auth/discord" class="arc-btn arc-btn-primary">
          Login with Discord
        </a>
      </div>
    );
  }

  return <>{children}</>;
}
