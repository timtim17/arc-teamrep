import { useState } from 'preact/hooks';
import { apiFetch } from '../api';

const MOCK_USERS = [
  { id: '100000000000000001', label: 'ARC Operator (Dev)', role: 'Operator' },
  { id: '100000000000000002', label: 'Team Rep Demo', role: 'Team Rep' },
  { id: '100000000000000003', label: 'POC Demo', role: 'Point of Contact' },
  { id: '100000000000000004', label: 'Student Member', role: 'No Leadership Role' },
];

export default function MockLogin() {
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signInAs(userId: string) {
    setLoadingId(userId);
    setError(null);
    try {
      await apiFetch('/api/auth/mock', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      window.location.href = '/';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mock login failed');
      setLoadingId(null);
    }
  }

  return (
    <div class="arc-card">
      <h2>Local Dev Discord Login</h2>
      <p class="arc-muted">
        Running in <code>DISCORD_API_MODE=mock</code>. Choose a test Discord account to sign in:
      </p>
      {error && <p class="arc-alert arc-alert-error">{error}</p>}
      <ul class="arc-list">
        {MOCK_USERS.map((user) => (
          <li key={user.id} class="arc-list-item">
            <div>
              <strong>{user.label}</strong>
              <div class="arc-meta">{user.role}</div>
            </div>
            <button
              type="button"
              class="arc-btn arc-btn-primary"
              disabled={loadingId !== null}
              onClick={() => void signInAs(user.id)}
            >
              {loadingId === user.id ? 'Signing in...' : 'Sign In'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
