import type { APIRoute } from 'astro';
import { getConfig } from '../../../lib/config';
import { getDiscordClient } from '../../../lib/discord';
import { jsonResponse } from '../../../lib/errors';
import { isPOC, isTeamRep } from '../../../lib/roles';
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
  const pocAssignments = await store.listPOCAssignmentsByUser(locals.session.userId);

  return jsonResponse({
    authenticated: true,
    user: {
      ...locals.session,
      roles,
      isTeamRep: isTeamRep(roles),
      isPOC: isPOC(roles),
      pocTeamIds: pocAssignments.map((a) => a.teamId),
    },
    csrfToken: locals.csrfToken,
    discordApiMode: getConfig().discordApiMode,
  });
};
