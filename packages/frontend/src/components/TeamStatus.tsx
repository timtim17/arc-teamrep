import { useEffect, useState } from 'preact/hooks';
import { apiFetch } from '../api';
import type { DiscordSyncResult, TeamRoleStatus } from '@arc-team-manager/shared';

interface TeamStatusProps {
  teamKey: string;
}

export default function TeamStatus({ teamKey }: TeamStatusProps) {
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
      const data = await apiFetch<TeamRoleStatus>(`/api/teams/${encodeURIComponent(teamKey)}/status`);
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load team status');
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
        setMessage(
          `Team Rep saved in the database, but Discord role sync failed: ${data.sync.error ?? 'unknown error'}.`,
        );
      } else {
        setMessage('You have been granted the Team Rep role.');
      }
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not acquire Team Rep role');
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
        setMessage('Discord roles synced successfully.');
      } else {
        setMessage(
          `Discord role sync is still failing: ${data.sync?.error ?? 'unknown error'}.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not retry Discord sync');
    } finally {
      setRetrying(false);
    }
  }

  if (loading) return <div class="arc-card"><p class="arc-muted">Checking your Discord roles...</p></div>;
  if (error) return <div class="arc-card"><p class="arc-alert arc-alert-error">{error}</p></div>;
  if (!status) return null;

  const hasBadges =
    status.isOperator || status.isServerDev || status.isTeamRep || status.isPOC;
  const hasActions =
    status.canAcquireTeamRep || status.canManagePOCs || status.canTransferTeamRep;

  return (
    <div class="arc-card">
      <h2>{status.team.name}</h2>
      {hasBadges && (
        <div class="arc-badges">
          {status.isOperator && <span class="arc-badge arc-badge-operator">Operator</span>}
          {status.isServerDev && <span class="arc-badge arc-badge-server-dev">Server Dev</span>}
          {status.isTeamRep && <span class="arc-badge arc-badge-rep">Team Rep</span>}
          {status.isPOC && <span class="arc-badge arc-badge-poc">Point of Contact</span>}
        </div>
      )}

      {message && (
        <p class={`arc-alert ${syncFailed ? 'arc-alert-error' : 'arc-alert-success'}`}>
          {message}
        </p>
      )}
      {syncFailed && (
        <button
          type="button"
          class="arc-btn arc-btn-secondary"
          disabled={retrying}
          onClick={() => void handleRetrySync()}
        >
          {retrying ? 'Retrying sync...' : 'Retry Discord Sync'}
        </button>
      )}

      {!status.authenticated ? (
        <div style={{ marginTop: '1.25rem' }}>
          <p>Sign in with Discord to verify your role or claim Team Rep access for this team.</p>
          <a href="/api/auth/discord" class="arc-btn arc-btn-primary">
            Login with Discord
          </a>
        </div>
      ) : hasActions ? (
        <div class="arc-actions-grid">
          {status.canAcquireTeamRep && (
            <div class="arc-subcard">
              <h3>Claim Team Rep Role</h3>
              <p class="arc-muted">
                You were given this team URL and do not currently have the Team Rep role.
              </p>
              <button
                type="button"
                class="arc-btn arc-btn-primary"
                disabled={acquiring}
                onClick={() => void handleAcquire()}
              >
                {acquiring ? 'Assigning role...' : 'Acquire Team Rep Role'}
              </button>
            </div>
          )}

          {status.canManagePOCs && (
            <div class="arc-subcard">
              <h3>Points of Contact ({status.pocs.length})</h3>
              <p class="arc-muted">Add or remove Point of Contact roles for your team.</p>
              <a href={`/teams/${teamKey}/poc`} class="arc-btn arc-btn-primary">
                Manage POCs
              </a>
            </div>
          )}

          {status.canTransferTeamRep && (
            <div class="arc-subcard">
              <h3>Transfer Team Rep Role</h3>
              <p class="arc-muted">Generate a one-time transfer link for your successor.</p>
              <a href={`/teams/${teamKey}/transfer`} class="arc-btn arc-btn-secondary">
                Transfer Team Rep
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
            {status.hasTeamRep ? 'Team Already Claimed' : 'No Team Actions Available'}
          </h3>
          <p class="arc-muted" style={{ margin: 0, lineHeight: 1.5 }}>
            {status.isPOC
              ? 'You are a Point of Contact for this team. POC membership does not grant management access; only the Team Rep can manage Points of Contact or transfer the team.'
              : 'This team already has a Team Rep. Only the Team Rep can manage Points of Contact or transfer the team.'}
          </p>
        </div>
      )}
    </div>
  );
}
