import { Loading } from './Loading';
import { useEffect, useState } from 'preact/hooks';
import { ApiError, apiFetch } from '../api';
import { useTranslation } from '../i18n';
import type {
  DiscordSyncResult,
  PocCandidate,
  TeamMembership,
  TeamRoleStatus,
} from '@arc-team-manager/shared';

interface POCManagerProps {
  teamKey: string;
}

export default function POCManager({ teamKey }: POCManagerProps) {
  const { t, locale } = useTranslation();
  const [pocs, setPocs] = useState<TeamMembership[]>([]);
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [candidates, setCandidates] = useState<PocCandidate[] | null>(null);

  async function loadPOCs() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<TeamRoleStatus>(
        `/api/teams/${encodeURIComponent(teamKey)}/status`,
      );
      setPocs(data.pocs);
      setCanManage(data.canManagePOCs);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('pocManager.failedLoad'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPOCs();
  }, [teamKey]);

  async function submitPOC(confirmUserId?: string) {
    if (!username.trim()) return;
    setSubmitting(true);
    setError(null);
    setMessage(null);
    setSyncWarning(null);
    try {
      const data = await apiFetch<{ sync?: DiscordSyncResult }>(
        `/api/teams/${encodeURIComponent(teamKey)}/poc`,
        {
          method: 'POST',
          body: JSON.stringify({
            username: username.trim(),
            ...(confirmUserId ? { confirmUserId } : {}),
          }),
        },
      );
      setMessage(t('pocManager.added', { username: username.trim() }));
      if (data.sync && !data.sync.ok) {
        setSyncWarning(t('pocManager.syncWarning', { error: data.sync.error ?? 'unknown error' }));
      }
      setUsername('');
      setCandidates(null);
      await loadPOCs();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'USERNAME_CONFIRMATION_REQUIRED') {
        const payload = err.data as { candidates?: PocCandidate[] };
        setCandidates(payload.candidates ?? []);
      } else {
        setError(err instanceof Error ? err.message : t('pocManager.failedAdd'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddPOC(e: Event) {
    e.preventDefault();
    await submitPOC();
  }

  async function handleRemovePOC(userId: string, displayName?: string) {
    setError(null);
    setMessage(null);
    setSyncWarning(null);
    try {
      const data = await apiFetch<{ sync?: DiscordSyncResult }>(
        `/api/teams/${encodeURIComponent(teamKey)}/poc/${encodeURIComponent(userId)}`,
        { method: 'DELETE' },
      );
      setMessage(t('pocManager.removed', { username: displayName ?? userId }));
      if (data.sync && !data.sync.ok) {
        setSyncWarning(t('pocManager.syncWarning', { error: data.sync.error ?? 'unknown error' }));
      }
      await loadPOCs();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('pocManager.failedRemove'));
    }
  }

  if (loading) {
    return (
      <div class="arc-card">
        <Loading label={t('common.loading')} />
      </div>
    );
  }

  const dateLocale =
    locale === 'zh' ? 'zh-CN' : locale === 'es' ? 'es-MX' : locale === 'en' ? 'en-US' : locale;

  return (
    <div class="arc-card">
      <h2>{t('pocManager.title')}</h2>
      <p class="arc-muted">{t('pocManager.subtitle')}</p>

      {error && <p class="arc-alert arc-alert-error">{error}</p>}
      {message && <p class="arc-alert arc-alert-success">{message}</p>}
      {syncWarning && <p class="arc-alert arc-alert-error">{syncWarning}</p>}

      {!canManage ? (
        <p class="arc-alert arc-alert-error">{t('pocManager.onlyManager')}</p>
      ) : (
        <>
          <form onSubmit={handleAddPOC} class="arc-inline-form">
            <input
              type="text"
              value={username}
              onInput={(e) => {
                setUsername((e.target as HTMLInputElement).value);
                setCandidates(null);
              }}
              placeholder={t('pocManager.placeholder')}
              required
              class="arc-input"
            />
            <button type="submit" disabled={submitting} class="arc-btn arc-btn-primary">
              {submitting ? t('pocManager.adding') : t('pocManager.add')}
            </button>
          </form>

          {candidates && (
            <div class="arc-alert arc-alert-error" role="alert">
              <p>{t('pocManager.confirmIntro', { username: username.trim() })}</p>
              {candidates.length === 0 ? (
                <p>{t('pocManager.noCandidates')}</p>
              ) : (
                <ul class="arc-list">
                  {candidates.map((candidate) => (
                    <li key={candidate.userId} class="arc-list-item">
                      <div>
                        <strong>{candidate.username}</strong>
                        {candidate.globalName && (
                          <span class="arc-meta"> ({candidate.globalName})</span>
                        )}
                        <div class="arc-meta">ID: {candidate.userId}</div>
                      </div>
                      <button
                        type="button"
                        class="arc-btn arc-btn-primary"
                        disabled={submitting}
                        onClick={() => void submitPOC(candidate.userId)}
                      >
                        {t('pocManager.addMember')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" class="arc-btn" onClick={() => setCandidates(null)}>
                {t('pocManager.cancel')}
              </button>
            </div>
          )}

          {pocs.length === 0 ? (
            <p class="arc-muted">{t('pocManager.none')}</p>
          ) : (
            <ul class="arc-list">
              {pocs.map((poc) => (
                <li key={poc.userId} class="arc-list-item">
                  <div>
                    <strong>{poc.username || poc.userId}</strong>
                    {poc.isTeamRep && (
                      <span class="arc-badge arc-badge-rep" style="margin-left: 0.5rem;">
                        {t('common.teamRep')}
                      </span>
                    )}
                    <div class="arc-meta">
                      {t('pocManager.meta', {
                        id: poc.userId,
                        date: new Date(poc.addedAt).toLocaleDateString(dateLocale),
                      })}
                    </div>
                  </div>
                  {!poc.isTeamRep && (
                    <button
                      type="button"
                      class="arc-btn arc-btn-danger"
                      onClick={() => void handleRemovePOC(poc.userId, poc.username)}
                    >
                      {t('pocManager.remove')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
