import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { RESTOptions } from '@discordjs/rest';
import { LiveDiscordClient } from '../src/lib/discord';
import { ExternalServiceError } from '../src/lib/errors';

interface CapturedRequest {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('LiveDiscordClient (via @discordjs/rest)', () => {
  const originalEnv = { ...process.env };
  let captured: CapturedRequest[] = [];
  let client: LiveDiscordClient;

  beforeEach(() => {
    process.env.DISCORD_CLIENT_ID = 'client-123';
    process.env.DISCORD_CLIENT_SECRET = 'secret-456';
    process.env.DISCORD_BOT_TOKEN = 'bot-token-789';
    process.env.DISCORD_GUILD_ID = 'guild-999';
    process.env.DISCORD_REDIRECT_URI = 'http://localhost:4321/api/auth/discord/callback';
    captured = [];

    const makeRequest = (async (url: string, init: RequestInit) => {
      const headers = new Headers(init?.headers);
      captured.push({ url, method: init?.method ?? 'GET', headers, body: init?.body });

      if (url.includes('/oauth2/token')) {
        return makeJsonResponse({
          access_token: 'oauth-acc',
          token_type: 'Bearer',
          expires_in: 604800,
          scope: 'identify guilds.members.read',
        });
      }
      if (url.endsWith('/users/@me') || url.endsWith('/users/%40me')) {
        return makeJsonResponse({ id: 'u-1', username: 'alice', global_name: 'Alice' });
      }
      if (
        url.includes('/users/@me/guilds/guild-999/member') ||
        url.includes('/users/%40me/guilds/guild-999/member')
      ) {
        return makeJsonResponse({ roles: ['r-rep', 'r-poc'] });
      }
      if (url.includes('/guilds/guild-999/members/search')) {
        return makeJsonResponse([
          { user: { id: 'u-2', username: 'bob_smith' }, roles: [] },
          { user: { id: 'u-3', username: 'bob' }, roles: ['r-poc'] },
        ]);
      }
      if (url.endsWith('/guilds/guild-999/members/missing')) {
        return makeJsonResponse({ message: 'Unknown Member', code: 10007 }, 404);
      }
      if (url.includes('/roles/role-denied')) {
        return makeJsonResponse({ message: 'Missing Permissions', code: 50013 }, 403);
      }
      if (url.includes('/roles/')) {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/guilds/guild-999/members/u-1')) {
        return makeJsonResponse({
          user: { id: 'u-1', username: 'alice', global_name: 'Alice' },
          roles: ['r-rep'],
        });
      }
      return makeJsonResponse({}, 404);
    }) as unknown as RESTOptions['makeRequest'];

    client = new LiveDiscordClient({ makeRequest });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('builds the OAuth authorize URL with expected scopes and state', () => {
    const url = new URL(client.getAuthorizeUrl('state-xyz'));
    expect(url.origin + url.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(url.searchParams.get('client_id')).toBe('client-123');
    expect(url.searchParams.get('scope')).toBe('identify guilds.members.read');
    expect(url.searchParams.get('state')).toBe('state-xyz');
  });

  it('exchanges OAuth code with form-encoded body and no auth header', async () => {
    const tokens = await client.exchangeCode('code-abc');
    expect(tokens.accessToken).toBe('oauth-acc');
    expect(captured[0]?.method).toBe('POST');
    expect(captured[0]?.url).toContain('/api/v10/oauth2/token');
    expect(captured[0]?.headers.get('authorization')).toBeNull();
    expect(captured[0]?.headers.get('content-type')).toContain('application/x-www-form-urlencoded');
    expect(String(captured[0]?.body)).toContain('code=code-abc');
  });

  it('fetches authenticated member using Bearer auth', async () => {
    const member = await client.getAuthenticatedMember('oauth-acc');
    expect(member.userId).toBe('u-1');
    expect(member.roles).toEqual(['r-rep', 'r-poc']);
    expect(captured[0]?.headers.get('authorization')).toBe('Bearer oauth-acc');
  });

  it('uses Bot auth for getMemberById and maps 404 to null', async () => {
    const member = await client.getMemberById('u-1');
    expect(member?.username).toBe('alice');
    expect(captured[0]?.headers.get('authorization')).toBe('Bot bot-token-789');

    const missing = await client.getMemberById('missing');
    expect(missing).toBeNull();
  });

  it('returns all guild member search matches from searchMembers', async () => {
    const members = await client.searchMembers('@Bob');
    expect(members.map((member) => member.userId)).toEqual(['u-2', 'u-3']);
    expect(captured[0]?.url).toContain('/guilds/guild-999/members/search');
    expect(captured[0]?.url).toContain('query=bob');
  });

  it('sends PUT/DELETE with Bot auth for addRole/removeRole and surfaces 403', async () => {
    await client.addRole('u-1', 'r-poc');
    expect(captured[0]?.method).toBe('PUT');
    expect(captured[0]?.url).toContain('/api/v10/guilds/guild-999/members/u-1/roles/r-poc');
    expect(captured[0]?.headers.get('authorization')).toBe('Bot bot-token-789');

    await client.removeRole('u-1', 'r-poc');
    expect(captured[1]?.method).toBe('DELETE');
    expect(captured[1]?.url).toContain('/api/v10/guilds/guild-999/members/u-1/roles/r-poc');

    await expect(client.addRole('u-1', 'role-denied')).rejects.toThrow(ExternalServiceError);
  });
});
