import type { APIRoute } from 'astro';
import { getDiscordClient } from '../../../lib/discord';
import { issueOAuthState } from '../../../lib/session';

export const GET: APIRoute = async ({ cookies, redirect }) => {
  const state = issueOAuthState(cookies);
  const discord = getDiscordClient();
  const authorizeUrl = discord.getAuthorizeUrl(state);
  return redirect(authorizeUrl, 302);
};
