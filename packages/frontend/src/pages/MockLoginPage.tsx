import { useEffect } from 'preact/hooks';
import MockLogin from '../components/MockLogin';
import { useSession } from '../session';

export function MockLoginPage() {
  const { loading, discordApiMode } = useSession();

  useEffect(() => {
    if (!loading && discordApiMode !== 'mock') {
      window.location.href = '/api/auth/discord';
    }
  }, [loading, discordApiMode]);

  return (
    <div class="page-container">
      <a href="/" class="back-link">
        &larr; Back to Home
      </a>
      {loading ? (
        <div class="arc-card">
          <p class="arc-muted">Loading...</p>
        </div>
      ) : discordApiMode === 'mock' ? (
        <MockLogin />
      ) : (
        <div class="arc-card">
          <p class="arc-muted">Mock login is disabled outside mock mode. Redirecting...</p>
        </div>
      )}
    </div>
  );
}
