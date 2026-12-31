import { Loading } from '../components/Loading';
import { useState } from 'preact/hooks';
import { useLocation } from 'wouter-preact';
import { discordAvatarUrl } from '../avatar';
import SelfRemovePOC from '../components/SelfRemovePOC';
import TeamList from '../components/TeamList';
import { useTranslation } from '../i18n';
import { useSession } from '../session';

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

export function HomePage() {
  const { loading, user } = useSession();
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const [teamCode, setTeamCode] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const authError = new URLSearchParams(window.location.search).get('authError');
  const avatarUrl = user ? discordAvatarUrl(user, 128) : null;
  const userIsTeamRep = user?.isTeamRep === true;
  const userIsPOC = user?.isPOC === true;
  const hasRoleBadges =
    user?.isOperator === true || user?.isServerDev === true || userIsTeamRep || userIsPOC;
  const canSelfRemovePOC =
    user !== null && user.pocTeamIds.some((teamId) => !user.repTeamIds.includes(teamId));
  const repTeams = user?.repTeams ?? [];

  async function copyValue(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1500);
    } catch {
      // Clipboard API unavailable
    }
  }

  function handleTeamJump(e: Event) {
    e.preventDefault();
    const raw = teamCode.trim();
    if (!raw) return;
    const match = raw.match(/\/teams\/([^/?#]+)/);
    const key = match ? match[1] : raw;
    setLocation(`/teams/${encodeURIComponent(key)}`);
  }

  return (
    <div class="page-container">
      <h1 style="margin-top: 0; color: var(--arc-blue);">{t('app.title')}</h1>
      <p class="arc-muted">{t('app.subtitle')}</p>

      {authError && (
        <p class="arc-alert arc-alert-error">{t('auth.error', { error: authError })}</p>
      )}

      {loading ? (
        <div class="arc-card">
          <Loading label={t('common.loading')} />
        </div>
      ) : !user ? (
        <div class="arc-card">
          <h2>{t('home.welcome')}</h2>
          <p>{t('home.welcomeBody')}</p>
          <div style="margin-top: 1.25rem;">
            <a href="/api/auth/discord" class="arc-btn arc-btn-primary">
              {t('common.loginWithDiscord')}
            </a>
          </div>
        </div>
      ) : (
        <>
          <div class="arc-card">
            <div class="account-header">
              {avatarUrl && (
                <img src={avatarUrl} alt="" class="account-avatar" width={56} height={56} />
              )}
              <div class="account-identity">
                <h2>{t('home.signedInAs', { username: user.username })}</h2>
                {hasRoleBadges && (
                  <div class="arc-badges account-badges">
                    {user.isOperator && (
                      <span class="arc-badge arc-badge-operator">{t('common.operator')}</span>
                    )}
                    {user.isServerDev && (
                      <span class="arc-badge arc-badge-server-dev">{t('common.serverDev')}</span>
                    )}
                    {userIsTeamRep && (
                      <span class="arc-badge arc-badge-rep">{t('common.teamRep')}</span>
                    )}
                    {userIsPOC && <span class="arc-badge arc-badge-poc">{t('common.poc')}</span>}
                  </div>
                )}
              </div>
            </div>
            {canSelfRemovePOC && (
              <div style="margin-top: 1rem;">
                <p class="arc-muted">{t('home.youHoldPoc')}</p>
                <SelfRemovePOC />
              </div>
            )}
          </div>

          {repTeams.length > 0 && (
            <div class="arc-card">
              <h2>{t(repTeams.length === 1 ? 'home.yourTeam' : 'home.yourTeams')}</h2>
              <p class="arc-muted">{t('home.yourTeamsBody')}</p>
              <ul class="arc-list">
                {repTeams.map((team) => (
                  <li key={team.id} class="arc-list-item">
                    <div class="arc-list-info">
                      <strong class="arc-team-name">{team.name}</strong>
                      <div class="arc-meta arc-code-row">
                        <span>
                          {t('home.code')} <code>{team.key}</code>
                        </span>
                        <button
                          type="button"
                          class="arc-copy-inline"
                          title={copiedKey === team.id ? t('home.copied') : t('home.copyCode')}
                          aria-label={t('home.copyCodeAria', { team: team.name })}
                          onClick={() => void copyValue(team.key, team.id)}
                        >
                          <CopyIcon />
                        </button>
                      </div>
                    </div>
                    <div class="arc-row-actions">
                      <a href={`/teams/${team.key}/poc`} class="arc-btn arc-btn-primary">
                        {t('home.managePocs')}
                      </a>
                      <a href={`/teams/${team.key}/transfer`} class="arc-btn arc-btn-secondary">
                        {t('home.transfer')}
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(user.isOperator || user.isServerDev) && <TeamList />}

          <div class="arc-card">
            <h2>{t('home.claimTeam')}</h2>
            <p class="arc-muted">{t('home.claimBody')}</p>
            <form class="arc-inline-form" onSubmit={handleTeamJump}>
              <input
                type="text"
                class="arc-input"
                placeholder={t('home.teamCode')}
                required
                value={teamCode}
                onInput={(e) => setTeamCode((e.target as HTMLInputElement).value)}
              />
              <button type="submit" class="arc-btn arc-btn-primary">
                {t('home.continue')}
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
