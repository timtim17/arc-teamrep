import { useState } from 'preact/hooks';
import { apiFetch } from '../api';
import { useTranslation } from '../i18n';
import type { DiscordSyncResult } from '@arc-team-manager/shared';

export default function SelfRemovePOC() {
  const { t } = useTranslation();
  const [removing, setRemoving] = useState(false);
  const [done, setDone] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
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
        setDoneMessage(t('selfRemove.syncFailed', { error: data.sync.error ?? 'unknown error' }));
      } else if (data.keptTeamIds && data.keptTeamIds.length > 0) {
        setDoneMessage(t('selfRemove.keptTeams'));
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('selfRemove.failed'));
    } finally {
      setRemoving(false);
    }
  }

  if (done) {
    return <p class="arc-alert arc-alert-success">{doneMessage ?? t('selfRemove.defaultDone')}</p>;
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
        {removing ? t('selfRemove.removing') : t('selfRemove.button')}
      </button>
    </div>
  );
}
