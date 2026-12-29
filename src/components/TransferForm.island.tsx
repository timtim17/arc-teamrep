import { useState } from 'preact/hooks';
import { apiFetch } from './api';

interface TransferFormProps {
  teamKey: string;
  teamName?: string;
  initialToken?: string;
  initialTransferUrl?: string;
  initialExpiresAt?: number;
  canInitiate: boolean;
}

function CopyIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export default function TransferForm({
  teamKey,
  teamName,
  initialToken,
  initialTransferUrl,
  initialExpiresAt,
  canInitiate,
}: TransferFormProps) {
  const [transferUrl, setTransferUrl] = useState<string | null>(initialTransferUrl ?? null);
  const [expiresAt, setExpiresAt] = useState<number | null>(initialExpiresAt ?? null);
  const [token] = useState(initialToken ?? '');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleInitiate() {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const data = await apiFetch<{
        transfer: { transferUrl: string; token: string; expiresAt: number };
      }>(`/api/teams/${encodeURIComponent(teamKey)}/transfer`, { method: 'POST' });
      setTransferUrl(data.transfer.transferUrl);
      setExpiresAt(data.transfer.expiresAt);
      setCopied(false);
      setMessage('Transfer link generated. Share it with your incoming Team Rep.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initiate transfer');
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!transferUrl) return;
    try {
      await navigator.clipboard.writeText(transferUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  async function handleConfirm(e: Event) {
    e.preventDefault();
    if (!token.trim()) return;
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      await apiFetch('/api/transfer/confirm', {
        method: 'POST',
        body: JSON.stringify({ token: token.trim() }),
      });
      setMessage('Team Rep role transferred successfully!');
      setTransferUrl(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm transfer');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div class="arc-card">
      <h2>{teamName ? `Transfer: ${teamName}` : 'Team Rep Role Transfer'}</h2>

      {error && <p class="arc-alert arc-alert-error">{error}</p>}
      {message && <p class="arc-alert arc-alert-success">{message}</p>}

      {initialToken ? (
        <form onSubmit={handleConfirm}>
          <p class="arc-muted">
            Accepting this transfer will grant you the Team Rep role and immediately remove the
            current Team Rep&apos;s access to manage this team.
          </p>
          <input type="hidden" value={token} />
          <button type="submit" disabled={loading} class="arc-btn arc-btn-primary">
            {loading ? 'Transferring...' : 'Accept & Confirm Team Rep Transfer'}
          </button>
        </form>
      ) : canInitiate ? (
        <>
          <p class="arc-muted">
            Share a one-time transfer link with your incoming Team Rep. Once they accept it, your
            Team Rep role and access to manage this team will be removed immediately. (You will
            only keep the Point of Contact role if you are still assigned as a POC on a team.)
          </p>

          {transferUrl ? (
            <>
              <div class="arc-inline-form">
                <input
                  type="text"
                  value={transferUrl}
                  readOnly
                  aria-label="Active transfer link"
                  class="arc-input"
                  onFocus={(e) => (e.target as HTMLInputElement).select()}
                />
                <button
                  type="button"
                  class="arc-btn arc-btn-primary arc-btn-icon"
                  title={copied ? 'Copied!' : 'Copy transfer link'}
                  aria-label="Copy transfer link"
                  onClick={() => void handleCopy()}
                >
                  {copied ? <CheckIcon /> : <CopyIcon />}
                </button>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  flexWrap: 'wrap',
                  marginTop: '0.5rem',
                }}
              >
                <span class="arc-meta">
                  One-time use
                  {expiresAt ? ` · Expires ${new Date(expiresAt * 1000).toLocaleString()}` : ''}
                </span>
                <button
                  type="button"
                  disabled={loading}
                  class="arc-btn arc-btn-secondary"
                  onClick={() => void handleInitiate()}
                >
                  {loading ? 'Replacing...' : 'Replace Link'}
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              disabled={loading}
              class="arc-btn arc-btn-primary"
              onClick={() => void handleInitiate()}
            >
              {loading ? 'Generating...' : 'Generate Transfer Link'}
            </button>
          )}
        </>
      ) : (
        <p class="arc-alert arc-alert-error">
          Only the current Team Rep can initiate a role transfer.
        </p>
      )}
    </div>
  );
}
