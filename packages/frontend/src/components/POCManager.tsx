import { useEffect, useState } from 'preact/hooks';
import { apiFetch } from '../api';
import type { DiscordSyncResult, TeamMembership, TeamRoleStatus } from '@arc-team-manager/shared';

interface POCManagerProps {
  teamKey: string;
}

export default function POCManager({ teamKey }: POCManagerProps) {
  const [pocs, setPocs] = useState<TeamMembership[]>([]);
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);

  async function loadPOCs() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<TeamRoleStatus>(`/api/teams/${encodeURIComponent(teamKey)}/status`);
      setPocs(data.pocs);
      setCanManage(data.canManagePOCs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Points of Contact');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPOCs();
  }, [teamKey]);

  async function handleAddPOC(e: Event) {
    e.preventDefault();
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
          body: JSON.stringify({ username: username.trim() }),
        },
      );
      setMessage(`Added ${username.trim()} as a Point of Contact.`);
      if (data.sync && !data.sync.ok) {
        setSyncWarning(
          `Saved to the database, but Discord role sync failed: ${data.sync.error ?? 'unknown error'}. Retry the action when ready.`,
        );
      }
      setUsername('');
      await loadPOCs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add Point of Contact');
    } finally {
      setSubmitting(false);
    }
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
      setMessage(`Removed ${displayName ?? userId} from Points of Contact.`);
      if (data.sync && !data.sync.ok) {
        setSyncWarning(
          `Saved to the database, but Discord role sync failed: ${data.sync.error ?? 'unknown error'}. Retry the action when ready.`,
        );
      }
      await loadPOCs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove Point of Contact');
    }
  }

  if (loading) return <div class="arc-card"><p class="arc-muted">Loading POCs...</p></div>;

  return (
    <div class="arc-card">
      <h2>Point of Contact Management</h2>
      <p class="arc-muted">
        Add Discord members by username to grant them the Point of Contact role for your team.
      </p>

      {error && <p class="arc-alert arc-alert-error">{error}</p>}
      {message && <p class="arc-alert arc-alert-success">{message}</p>}
      {syncWarning && <p class="arc-alert arc-alert-error">{syncWarning}</p>}

      {!canManage ? (
        <p class="arc-alert arc-alert-error">
          Only a Team Rep or Operator can manage Points of Contact for this team.
        </p>
      ) : (
        <>
          <form onSubmit={handleAddPOC} class="arc-inline-form">
            <input
              type="text"
              value={username}
              onInput={(e) => setUsername((e.target as HTMLInputElement).value)}
              placeholder="Discord username (e.g. student_member)"
              required
              class="arc-input"
            />
            <button type="submit" disabled={submitting} class="arc-btn arc-btn-primary">
              {submitting ? 'Adding...' : 'Add POC'}
            </button>
          </form>

          {pocs.length === 0 ? (
            <p class="arc-muted">No Points of Contact assigned to this team yet.</p>
          ) : (
            <ul class="arc-list">
              {pocs.map((poc) => (
                <li key={poc.userId} class="arc-list-item">
                  <div>
                    <strong>{poc.username || poc.userId}</strong>
                    {poc.isTeamRep && (
                      <span class="arc-badge arc-badge-rep" style="margin-left: 0.5rem;">
                        Team Rep
                      </span>
                    )}
                    <div class="arc-meta">
                      ID: {poc.userId} · Added {new Date(poc.addedAt).toLocaleDateString()}
                    </div>
                  </div>
                  {!poc.isTeamRep && (
                    <button
                      type="button"
                      class="arc-btn arc-btn-danger"
                      onClick={() => void handleRemovePOC(poc.userId, poc.username)}
                    >
                      Remove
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
