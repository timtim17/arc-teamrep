import { useState } from 'preact/hooks';
import { apiFetch } from '../api';
import type { DiscordSyncResult } from '@arc-team-manager/shared';

export default function SelfRemovePOC() {
  const [removing, setRemoving] = useState(false);
  const [done, setDone] = useState(false);
  const [doneMessage, setDoneMessage] = useState(
    'Your Point of Contact role has been removed. Refresh to update your session view.',
  );
  const [error, setError] = useState<string | null>(null);

  async function handleRemove() {
    setRemoving(true);
    setError(null);
    try {
      const data = await apiFetch<{
        removedFromTeams?: string[];
        keptTeamIds?: string[];
        sync?: DiscordSyncResult;
      }>('/api/roles/poc/remove', { method: 'POST' });
      if (data.sync && !data.sync.ok) {
        setDoneMessage(
          `Database updated, but Discord role sync failed: ${data.sync.error ?? 'unknown error'}. You can retry from the team page.`,
        );
      } else if (data.keptTeamIds && data.keptTeamIds.length > 0) {
        setDoneMessage(
          'Removed your POC membership from other teams. You keep POC membership on teams where you are Team Rep.',
        );
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove POC role');
    } finally {
      setRemoving(false);
    }
  }

  if (done) {
    return (
      <p class="arc-alert arc-alert-success">{doneMessage}</p>
    );
  }

  return (
    <div>
      {error && <p class="arc-alert arc-alert-error">{error}</p>}
      <button
        type="button"
        class="arc-btn arc-btn-danger"
        disabled={removing}
        onClick={() => void handleRemove()}
      >
        {removing ? 'Removing...' : 'Remove My Point of Contact Role'}
      </button>
    </div>
  );
}
