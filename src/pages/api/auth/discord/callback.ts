import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../../lib/audit';
import { getDiscordClient } from '../../../../lib/discord';
import {
  buildSessionFromMember,
  consumeOAuthState,
  setSessionCookie,
} from '../../../../lib/session';

export const GET: APIRoute = async ({ url, cookies, redirect }) => {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  if (error) {
    return redirect(`/?authError=${encodeURIComponent(error)}`, 302);
  }

  if (!code || !consumeOAuthState(cookies, state)) {
    return redirect('/?authError=invalid_state', 302);
  }

  try {
    const discord = getDiscordClient();
    const tokens = await discord.exchangeCode(code);
    const member = await discord.getAuthenticatedMember(tokens.accessToken);
    const sessionPayload = buildSessionFromMember(member);

    await setSessionCookie(cookies, sessionPayload);

    logAuditEvent({
      eventType: 'AUTH_LOGIN',
      actorUserId: member.userId,
      details: { username: member.username, isOperator: sessionPayload.isOperator },
    });

    return redirect('/', 302);
  } catch (err) {
    console.error('Discord OAuth callback failed:', err);
    return redirect('/?authError=oauth_failed', 302);
  }
};
