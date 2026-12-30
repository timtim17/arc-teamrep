import type { APIRoute } from 'astro';
import { getConfig } from '../../../lib/config';
import { getDiscordClient } from '../../../lib/discord';
import { jsonResponse } from '../../../lib/errors';
import { getDataStore } from '../../../lib/store';

export const GET: APIRoute = async ({ locals }) => {
  if (!locals.session) {
    return jsonResponse({
      authenticated: false,
      user: null,
      csrfToken: locals.csrfToken,
      discordApiMode: getConfig().discordApiMode,
    });
  }

  const discord = getDiscordClient();
  const store = getDataStore();
  const member = await discord.getMemberById(locals.session.userId);
  const roles = member?.roles ?? locals.session.roles;
  const memberships = await store.listMembershipsByUser(locals.session.userId);
  const repTeamIds = memberships
    .filter((membership) => membership.isTeamRep)
    .map((membership) => membership.teamId);
  const pocTeamIds = memberships
    .filter((membership) => membership.isPOC)
    .map((membership) => membership.teamId);

  return jsonResponse({
    authenticated: true,
    user: {
      ...locals.session,
      roles,
      isTeamRep: repTeamIds.length > 0,
      isPOC: pocTeamIds.length > 0,
      repTeamIds,
      pocTeamIds,
    },
    csrfToken: locals.csrfToken,
    discordApiMode: getConfig().discordApiMode,
  });
};
