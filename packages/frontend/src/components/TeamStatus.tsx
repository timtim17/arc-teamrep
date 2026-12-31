import { Loading } from './Loading';
import { useEffect, useState } from 'preact/hooks';
import { apiFetch } from '../api';
import { useTranslation } from '../i18n';
import type { DiscordSyncResult, TeamRoleStatus } from '@arc-team-manager/shared';

interface TeamStatusProps {
  teamKey: string;
}

export default function TeamStatus({ teamKey }: TeamStatusProps) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<TeamRoleStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [acquiring, setAcquiring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  async function loadStatus() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<TeamRoleStatus>(
        `/api/teams/${encodeURIComponent(teamKey)}/status`,
      );
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('teamStatus.failedLoad'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStatus();
  }, [teamKey]);

  async function handleAcquire() {
    setAcquiring(true);
    setError(null);
    setMessage(null);
    setSyncFailed(false);
    try {
      const data = await apiFetch<{ sync?: DiscordSyncResult }>(
        `/api/teams/${encodeURIComponent(teamKey)}/acquire`,
        { method: 'POST' },
      );
      if (data.sync && !data.sync.ok) {
        setSyncFailed(true);
        setMessage(t('teamStatus.syncFailed', { error: data.sync.error ?? 'unknown error' }));
      } else {
        setMessage(t('teamStatus.teamRepGranted'));
      }
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('teamStatus.couldNotAcquire'));
    } finally {
      setAcquiring(false);
    }
  }

  async function handleRetrySync() {
    setRetrying(true);
    setError(null);
    try {
      const data = await apiFetch<{ sync?: DiscordSyncResult }>('/api/roles/sync', {
        method: 'POST',
      });
      if (data.sync && data.sync.ok) {
        setSyncFailed(false);
        setMessage(t('teamStatus.synced'));
      } else {
        setMessage(
          t('teamStatus.syncStillFailing', { error: data.sync?.error ?? 'unknown error' }),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('teamStatus.couldNotRetry'));
    } finally {
      setRetrying(false);
    }
  }

  if (loading) {
    return (
      <div class="arc-card">
        <Loading label={t('teamStatus.checking')} />
      </div>
    );
  }
  if (error) {
    return (
      <div class="arc-card">
        <p class="arc-alert arc-alert-error">{error}</p>
      </div>
    );
  }
  if (!status) return null;

  const hasBadges = status.isOperator || status.isServerDev || status.isTeamRep || status.isPOC;
  const hasActions = status.canAcquireTeamRep || status.canManagePOCs || status.canTransferTeamRep;

  return (
    <div class="arc-card">
      <h2>{status.team.name}</h2>
      {hasBadges && (
        <div class="arc-badges">
          {status.isOperator && (
            <span class="arc-badge arc-badge-operator">{t('common.operator')}</span>
          )}
          {status.isServerDev && (
            <span class="arc-badge arc-badge-server-dev">{t('common.serverDev')}</span>
          )}
          {status.isTeamRep && <span class="arc-badge arc-badge-rep">{t('common.teamRep')}</span>}
          {status.isPOC && <span class="arc-badge arc-badge-poc">{t('common.poc')}</span>}
        </div>
      )}

      {message && (
        <p class={`arc-alert ${syncFailed ? 'arc-alert-error' : 'arc-alert-success'}`}>{message}</p>
      )}
      {syncFailed && (
        <button
          type="button"
          class="arc-btn arc-btn-secondary"
          disabled={retrying}
          onClick={() => void handleRetrySync()}
        >
          {retrying ? t('teamStatus.retryingSync') : t('teamStatus.retrySync')}
        </button>
      )}

      {!status.authenticated ? (
        <div style={{ marginTop: '1.25rem' }}>
          <p>{t('teamStatus.signInPrompt')}</p>
          <a href="/api/auth/discord" class="arc-btn arc-btn-primary">
            {t('common.loginWithDiscord')}
          </a>
        </div>
      ) : hasActions ? (
        <div class="arc-actions-grid">
          {status.canAcquireTeamRep && (
            <div class="arc-subcard">
              <h3>{t('teamStatus.claimTitle')}</h3>
              <p class="arc-muted">{t('teamStatus.claimBody')}</p>
              <button
                type="button"
                class="arc-btn arc-btn-primary"
                disabled={acquiring}
                onClick={() => void handleAcquire()}
              >
                {acquiring ? t('teamStatus.assigning') : t('teamStatus.acquire')}
              </button>
            </div>
          )}

          {status.canManagePOCs && (
            <div class="arc-subcard">
              <h3>{t('teamStatus.pocsTitle', { count: status.pocs.length })}</h3>
              <p class="arc-muted">{t('teamStatus.pocsBody')}</p>
              <a href={`/teams/${teamKey}/poc`} class="arc-btn arc-btn-primary">
                {t('home.managePocs')}
              </a>
            </div>
          )}

          {status.canTransferTeamRep && (
            <div class="arc-subcard">
              <h3>{t('teamStatus.transferTitle')}</h3>
              <p class="arc-muted">{t('teamStatus.transferBody')}</p>
              <a href={`/teams/${teamKey}/transfer`} class="arc-btn arc-btn-secondary">
                {t('teamStatus.transferBtn')}
              </a>
            </div>
          )}
        </div>
      ) : (
        <div class="arc-empty-state" style={{ marginTop: '0.5rem' }}>
          <h3
            style={{
              fontFamily: 'var(--wa-font-family-body)',
              fontWeight: 600,
              fontSize: '1rem',
              lineHeight: 1.4,
              margin: '0 0 0.25rem',
            }}
          >
            {status.hasTeamRep ? t('teamStatus.alreadyClaimed') : t('teamStatus.noActions')}
          </h3>
          <p class="arc-muted" style={{ margin: 0, lineHeight: 1.5 }}>
            {status.isPOC ? t('teamStatus.pocNoAccess') : t('teamStatus.teamHasRep')}
          </p>
        </div>
      )}
    </div>
  );
}
