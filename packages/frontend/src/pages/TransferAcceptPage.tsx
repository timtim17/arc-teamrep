import { useEffect, useState } from 'preact/hooks';
import { useParams } from 'wouter-preact';
import type { TransferInviteInfo } from '@arc-team-manager/shared';
import { apiFetch } from '../api';
import { AuthGuard } from '../components/AuthGuard';
import TransferForm from '../components/TransferForm';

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

  if (loading) {
    return (
      <div class="arc-card">
        <p class="arc-muted">Loading transfer link...</p>
      </div>
    );
  }

  if (invalid || !invite) {
    return (
      <div class="arc-card">
        <h2>Transfer Link Invalid or Expired</h2>
        <p class="arc-muted">Ask your current Team Rep to generate a new transfer link.</p>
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

  return (
    <div class="page-container">
      <a href="/" class="back-link">
        &larr; Back to Dashboard
      </a>
      <AuthGuard>
        <TransferAcceptContent token={token} />
      </AuthGuard>
    </div>
  );
}
