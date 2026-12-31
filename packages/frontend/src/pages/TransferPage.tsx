import { Loading } from '../components/Loading';
import { useEffect, useState } from 'preact/hooks';
import { useParams, useSearch } from 'wouter-preact';
import type { TeamRoleStatus, TransferInitiation } from '@arc-team-manager/shared';
import { apiFetch } from '../api';
import { AuthGuard } from '../components/AuthGuard';
import TransferForm from '../components/TransferForm';
import { useTranslation } from '../i18n';

function TransferPageContent({ teamKey, token }: { teamKey: string; token?: string }) {
  const [loading, setLoading] = useState(true);
  const [canInitiate, setCanInitiate] = useState(false);
  const [initialTransferUrl, setInitialTransferUrl] = useState<string | undefined>();
  const [initialExpiresAt, setInitialExpiresAt] = useState<number | undefined>();

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const status = await apiFetch<TeamRoleStatus>(
          `/api/teams/${encodeURIComponent(teamKey)}/status`,
        );
        if (cancelled) return;
        setCanInitiate(status.canTransferTeamRep);

        if (status.canTransferTeamRep && !token) {
          const data = await apiFetch<{ transfer: TransferInitiation | null }>(
            `/api/teams/${encodeURIComponent(teamKey)}/transfer`,
          );
          if (cancelled) return;
          if (data.transfer) {
            setInitialTransferUrl(data.transfer.transferUrl);
            setInitialExpiresAt(data.transfer.expiresAt);
          }
        }
      } catch {
        if (!cancelled) setCanInitiate(false);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [teamKey, token]);

  const { t } = useTranslation();

  if (loading) {
    return (
      <div class="arc-card">
        <Loading label={t('transfer.loadingDetails')} />
      </div>
    );
  }

  return (
    <TransferForm
      teamKey={teamKey}
      initialToken={token}
      initialTransferUrl={initialTransferUrl}
      initialExpiresAt={initialExpiresAt}
      canInitiate={canInitiate}
    />
  );
}

export function TransferPage() {
  const params = useParams<{ key: string }>();
  const teamKey = params.key ?? '';
  const search = useSearch();
  const token = new URLSearchParams(search).get('token') ?? undefined;
  const { t } = useTranslation();

  return (
    <div class="page-container">
      <a href="/" class="back-link">
        &larr; {t('common.backDashboard')}
      </a>
      <AuthGuard>
        <TransferPageContent teamKey={teamKey} token={token} />
      </AuthGuard>
    </div>
  );
}
