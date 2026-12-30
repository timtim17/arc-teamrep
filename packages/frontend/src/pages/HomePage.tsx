import { useState } from 'preact/hooks';
import { useLocation } from 'wouter-preact';
import { discordAvatarUrl } from '../avatar';
import SelfRemovePOC from '../components/SelfRemovePOC';
import TeamList from '../components/TeamList';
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
      <h1 style="margin-top: 0; color: var(--arc-blue);">ARC Discord Team Manager</h1>
      <p class="arc-muted">
        Manage Team Rep and Point of Contact roles for ARC Robotics Discord.
      </p>

      {authError && <p class="arc-alert arc-alert-error">Authentication error: {authError}</p>}

      {loading ? (
        <div class="arc-card">
          <p class="arc-muted">Loading...</p>
        </div>
      ) : !user ? (
        <div class="arc-card">
          <h2>Welcome</h2>
          <p>Sign in with Discord to manage your team's leadership roles.</p>
          <div style="margin-top: 1.25rem;">
            <a href="/api/auth/discord" class="arc-btn arc-btn-primary">
              Login with Discord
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
                <h2>Signed in as {user.username}</h2>
                {hasRoleBadges && (
                  <div class="arc-badges account-badges">
                    {user.isOperator && <span class="arc-badge arc-badge-operator">Operator</span>}
                    {user.isServerDev && (
                      <span class="arc-badge arc-badge-server-dev">Server Dev</span>
                    )}
                    {userIsTeamRep && <span class="arc-badge arc-badge-rep">Team Rep</span>}
                    {userIsPOC && <span class="arc-badge arc-badge-poc">Point of Contact</span>}
                  </div>
                )}
              </div>
            </div>
            {canSelfRemovePOC && (
              <div style="margin-top: 1rem;">
                <p class="arc-muted">You currently hold the Point of Contact role.</p>
                <SelfRemovePOC />
              </div>
            )}
          </div>

          {repTeams.length > 0 && (
            <div class="arc-card">
              <h2>Your {repTeams.length === 1 ? 'Team' : 'Teams'}</h2>
              <p class="arc-muted">Manage Points of Contact or transfer your Team Rep role.</p>
              <ul class="arc-list">
                {repTeams.map((team) => (
                  <li key={team.id} class="arc-list-item">
                    <div class="arc-list-info">
                      <strong class="arc-team-name">{team.name}</strong>
                      <div class="arc-meta arc-code-row">
                        <span>
                          Code: <code>{team.key}</code>
                        </span>
                        <button
                          type="button"
                          class="arc-copy-inline"
                          title={copiedKey === team.id ? 'Copied!' : 'Copy team code'}
                          aria-label={`Copy code for ${team.name}`}
                          onClick={() => void copyValue(team.key, team.id)}
                        >
                          <CopyIcon />
                        </button>
                      </div>
                    </div>
                    <div class="arc-row-actions">
                      <a href={`/teams/${team.key}/poc`} class="arc-btn arc-btn-primary">
                        Manage POCs
                      </a>
                      <a href={`/teams/${team.key}/transfer`} class="arc-btn arc-btn-secondary">
                        Transfer
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(user.isOperator || user.isServerDev) && <TeamList />}

          <div class="arc-card">
            <h2>Claim a Team</h2>
            <p class="arc-muted">
              Have a team code from an ARC Operator? Enter it below to claim the Team Rep role.
            </p>
            <form class="arc-inline-form" onSubmit={handleTeamJump}>
              <input
                type="text"
                class="arc-input"
                placeholder="Team code"
                required
                value={teamCode}
                onInput={(e) => setTeamCode((e.target as HTMLInputElement).value)}
              />
              <button type="submit" class="arc-btn arc-btn-primary">
                Continue
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
