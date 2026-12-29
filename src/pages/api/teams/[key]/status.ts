import type { APIRoute } from 'astro';
import { requireSession, requireTeamByKey } from '../../../../lib/auth';
import { getDiscordClient } from '../../../../lib/discord';
import { errorResponse, jsonResponse } from '../../../../lib/errors';
import { getTeamRoleStatus } from '../../../../lib/roles';
import { getDataStore } from '../../../../lib/store';

export const GET: APIRoute = async ({ params, locals }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const team = await requireTeamByKey(store, params.key);
    const status = await getTeamRoleStatus(team, session, discord, store);
    return jsonResponse(status);
  } catch (err) {
    return errorResponse(err);
  }
};
