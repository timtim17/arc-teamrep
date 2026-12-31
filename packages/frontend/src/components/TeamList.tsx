import { Loading } from './Loading';
import { useEffect, useState } from 'preact/hooks';
import { apiFetch } from '../api';
import { useTranslation } from '../i18n';

interface TeamSummary {
  id: string;
  key: string;
  name: string;
  url: string;
  path: string;
  pocCount: number;
  createdAt: string;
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

export default function TeamList() {
  const { t, locale } = useTranslation();
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [newTeamName, setNewTeamName] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function loadTeams() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ teams: TeamSummary[] }>('/api/teams');
      setTeams(data.teams);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('teamList.failedLoad'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTeams();
  }, []);

  async function handleCreateTeam(e: Event) {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/api/teams', {
        method: 'POST',
        body: JSON.stringify({ name: newTeamName.trim() }),
      });
      setNewTeamName('');
      await loadTeams();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('teamList.failedCreate'));
    } finally {
      setSubmitting(false);
    }
  }

  async function copyValue(value: string, marker: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(marker);
      setTimeout(() => setCopiedId((prev) => (prev === marker ? null : prev)), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  const dateLocale =
    locale === 'zh' ? 'zh-CN' : locale === 'es' ? 'es-MX' : locale === 'en' ? 'en-US' : locale;

  return (
    <div class="arc-card">
      <h2>{t('teamList.title')}</h2>
      <p class="arc-muted">{t('teamList.subtitle')}</p>

      <form onSubmit={handleCreateTeam} class="arc-inline-form">
        <input
          type="text"
          value={newTeamName}
          onInput={(e) => setNewTeamName((e.target as HTMLInputElement).value)}
          placeholder={t('teamList.placeholder')}
          required
          minLength={2}
          maxLength={80}
          class="arc-input"
        />
        <button type="submit" disabled={submitting} class="arc-btn arc-btn-primary">
          {submitting ? t('teamList.creating') : t('teamList.create')}
        </button>
      </form>

      {error && <p class="arc-alert arc-alert-error">{error}</p>}

      {loading ? (
        <Loading label={t('teamList.loading')} />
      ) : teams.length === 0 ? (
        <p class="arc-muted">{t('teamList.empty')}</p>
      ) : (
        <ul class="arc-list">
          {teams.map((team) => {
            const codeMarker = `code:${team.id}`;
            const urlMarker = `url:${team.id}`;
            return (
              <li key={team.id} class="arc-list-item">
                <div class="arc-list-info">
                  <strong class="arc-team-name">{team.name}</strong>
                  <div class="arc-meta arc-code-row">
                    <span>
                      {t('teamList.code')} <code>{team.key}</code>
                    </span>
                    <button
                      type="button"
                      class="arc-copy-inline"
                      title={
                        copiedId === codeMarker ? t('teamList.copiedCode') : t('teamList.copyCode')
                      }
                      aria-label={t('teamList.copyCodeAria', { team: team.name })}
                      onClick={() => void copyValue(team.key, codeMarker)}
                    >
                      {copiedId === codeMarker ? <CheckIcon /> : <CopyIcon />}
                    </button>
                  </div>
                  <div class="arc-meta">
                    {t('teamList.meta', {
                      count: team.pocCount,
                      date: new Date(team.createdAt).toLocaleDateString(dateLocale),
                    })}
                  </div>
                </div>
                <div class="arc-row-actions">
                  <button
                    type="button"
                    class="arc-btn arc-btn-secondary arc-btn-icon"
                    title={
                      copiedId === urlMarker ? t('teamList.copiedUrl') : t('teamList.copyLink')
                    }
                    aria-label={t('teamList.copyLinkAria', { team: team.name })}
                    onClick={() => void copyValue(team.url, urlMarker)}
                  >
                    {copiedId === urlMarker ? <CheckIcon /> : <CopyIcon />}
                  </button>
                  <a href={`${team.path}/poc`} class="arc-btn arc-btn-primary">
                    {t('teamList.managePocs')}
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
