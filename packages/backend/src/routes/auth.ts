import { Hono } from 'hono';
import { mockLoginRequestSchema } from '@arc-team-manager/shared';
import { logAuditEvent } from '../lib/audit';
import { getConfig } from '../lib/config';
import type { AppEnv } from '../lib/context';
import { getDiscordClient } from '../lib/discord';
import { ForbiddenError, ValidationError } from '../lib/errors';
import { isOperator, isServerDev } from '../lib/roles';
import {
  buildSessionFromMember,
  clearSessionCookie,
  consumeOAuthState,
  issueOAuthState,
  setSessionCookie,
} from '../lib/session';
import { getDataStore } from '../lib/store';
import type { SessionResponse, SessionUser } from '../lib/types';

async function readJson(request: Request): Promise<unknown> {
  return await request.json().catch(() => null);
}

export const authRoutes = new Hono<AppEnv>();

authRoutes.get('/discord', (c) => {
  const state = issueOAuthState(c);
  const discord = getDiscordClient();
  const authorizeUrl = discord.getAuthorizeUrl(state);
  return c.redirect(authorizeUrl, 302);
});

authRoutes.get('/discord/callback', async (c) => {
  const code = c.req.query('code');
  const state = c.req.query('state') ?? null;
  const error = c.req.query('error');

  if (error) {
    return c.redirect(`/?authError=${encodeURIComponent(error)}`, 302);
  }

  if (!code || !consumeOAuthState(c, state)) {
    return c.redirect('/?authError=invalid_state', 302);
  }

  try {
    const discord = getDiscordClient();
    const tokens = await discord.exchangeCode(code);
    const member = await discord.getAuthenticatedMember(tokens.accessToken);
    const sessionPayload = buildSessionFromMember(member);

    await setSessionCookie(c, sessionPayload);

    logAuditEvent({
      eventType: 'AUTH_LOGIN',
      actorUserId: member.userId,
      details: { username: member.username, isOperator: sessionPayload.isOperator },
    });

    return c.redirect('/', 302);
  } catch (err) {
    console.error('Discord OAuth callback failed:', err);
    return c.redirect('/?authError=oauth_failed', 302);
  }
});

authRoutes.post('/logout', (c) => {
  const session = c.get('session');
  if (session) {
    logAuditEvent({
      eventType: 'AUTH_LOGOUT',
      actorUserId: session.userId,
    });
  }
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.post('/mock', async (c) => {
  const config = getConfig();
  if (config.discordApiMode !== 'mock') {
    throw new ForbiddenError('Mock login is disabled outside mock mode');
  }

  const rawBody = await readJson(c.req.raw);
  const parsed = mockLoginRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ValidationError('userId is required');
  }

  const discord = getDiscordClient();
  const member = await discord.getMemberById(parsed.data.userId);
  if (!member) {
    throw new ValidationError('Unknown mock Discord user');
  }

  const sessionPayload = buildSessionFromMember(member);
  await setSessionCookie(c, sessionPayload);

  logAuditEvent({
    eventType: 'AUTH_LOGIN',
    actorUserId: member.userId,
    details: { username: member.username, mock: true },
  });

  return c.json({ ok: true, user: sessionPayload });
});

authRoutes.get('/session', async (c) => {
  const session = c.get('session');
  const config = getConfig();

  if (!session) {
    const body: SessionResponse = {
      authenticated: false,
      user: null,
      csrfToken: c.get('csrfToken'),
      discordApiMode: config.discordApiMode,
    };
    return c.json(body);
  }

  const store = getDataStore();
  // Display/session bootstrap only; server actions enforce live Discord admin roles.
  const roles = session.roles;
  const memberships = await store.listMembershipsByUser(session.userId);
  const repTeamIds = memberships
    .filter((membership) => membership.isTeamRep)
    .map((membership) => membership.teamId);
  const pocTeamIds = memberships
    .filter((membership) => membership.isPOC)
    .map((membership) => membership.teamId);
  const repTeams = (await store.listTeamsByRep(session.userId)).map((team) => ({
    id: team.id,
    key: team.key,
    name: team.name,
    createdAt: team.createdAt,
  }));

  const user: SessionUser = {
    ...session,
    roles,
    isOperator: isOperator(roles),
    isServerDev: isServerDev(roles),
    isTeamRep: repTeamIds.length > 0,
    isPOC: pocTeamIds.length > 0,
    repTeamIds,
    pocTeamIds,
    repTeams,
  };

  const body: SessionResponse = {
    authenticated: true,
    user,
    csrfToken: c.get('csrfToken'),
    discordApiMode: config.discordApiMode,
  };
  return c.json(body);
});
