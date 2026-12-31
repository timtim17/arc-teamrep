import { Loading } from '../components/Loading';
import { useEffect, useState } from 'preact/hooks';
import { useParams } from 'wouter-preact';
import type { TransferInviteInfo } from '@arc-team-manager/shared';
import { apiFetch } from '../api';
import { AuthGuard } from '../components/AuthGuard';
import TransferForm from '../components/TransferForm';
import { useTranslation } from '../i18n';

function TransferAcceptContent({ token }: { token: string }) {
  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState<TransferInviteInfo | null>(null);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const data = await apiFetch<TransferInviteInfo>(
          `/api/transfer/${encodeURIComponent(token)}`,
        );
        if (!cancelled) setInvite(data);
      } catch {
        if (!cancelled) setInvalid(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const { t } = useTranslation();

  if (loading) {
    return (
      <div class="arc-card">
        <Loading label={t('transfer.loadingLink')} />
      </div>
    );
  }

  if (invalid || !invite) {
    return (
      <div class="arc-card">
        <h2>{t('transfer.invalidTitle')}</h2>
        <p class="arc-muted">{t('transfer.invalidBody')}</p>
      </div>
    );
  }

  return (
    <TransferForm
      teamKey={invite.team.key}
      teamName={invite.team.name}
      initialToken={token}
      canInitiate={false}
    />
  );
}

export function TransferAcceptPage() {
  const params = useParams<{ token: string }>();
  const token = params.token ?? '';
  const { t } = useTranslation();

  return (
    <div class="page-container">
      <a href="/" class="back-link">
        &larr; {t('common.backDashboard')}
      </a>
      <AuthGuard>
        <TransferAcceptContent token={token} />
      </AuthGuard>
    </div>
  );
}
