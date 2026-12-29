import { useState } from 'preact/hooks';
import { apiFetch } from './api';

export default function SelfRemovePOC() {
  const [removing, setRemoving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRemove() {
    setRemoving(true);
    setError(null);
    try {
      await apiFetch('/api/roles/poc/remove', { method: 'POST' });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove POC role');
    } finally {
      setRemoving(false);
    }
  }

  if (done) {
    return (
      <p class="arc-alert arc-alert-success">
        Your Point of Contact role has been removed. Refresh to update your session view.
      </p>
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
