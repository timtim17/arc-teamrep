import { useState } from 'preact/hooks';
import { apiFetch } from '../api';
import { useTranslation } from '../i18n';

const MOCK_USERS = [
  { id: '100000000000000001', label: 'ARC Operator (Dev)', roleKey: 'common.operator' },
  { id: '100000000000000002', label: 'Team Rep Demo', roleKey: 'common.teamRep' },
  { id: '100000000000000003', label: 'POC Demo', roleKey: 'common.poc' },
  { id: '100000000000000004', label: 'Student Member', roleKey: 'mock.noRole' },
];

export default function MockLogin() {
  const { t } = useTranslation();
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
      setError(err instanceof Error ? err.message : t('mock.failed'));
      setLoadingId(null);
    }
  }

  return (
    <div class="arc-card">
      <h2>{t('mock.title')}</h2>
      <p class="arc-muted">
        {t('mock.runningIn')} <code>DISCORD_API_MODE=mock</code>. {t('mock.chooseAccount')}
      </p>
      {error && <p class="arc-alert arc-alert-error">{error}</p>}
      <ul class="arc-list">
        {MOCK_USERS.map((user) => (
          <li key={user.id} class="arc-list-item">
            <div>
              <strong>{user.label}</strong>
              <div class="arc-meta">{t(user.roleKey)}</div>
            </div>
            <button
              type="button"
              class="arc-btn arc-btn-primary"
              disabled={loadingId !== null}
              onClick={() => void signInAs(user.id)}
            >
              {loadingId === user.id ? t('mock.signingIn') : t('mock.signIn')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
