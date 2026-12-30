import { useEffect } from 'preact/hooks';

export function AuthCallbackPage() {
  useEffect(() => {
    window.location.replace(`/api/auth/discord/callback${window.location.search}`);
  }, []);

  return (
    <div class="page-container">
      <div class="arc-card">
        <p class="arc-muted">Completing sign in...</p>
      </div>
    </div>
  );
}
