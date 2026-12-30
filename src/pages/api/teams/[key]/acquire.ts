import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../../lib/audit';
import { requireSession, requireTeamByKey } from '../../../../lib/auth';
import { getDiscordClient } from '../../../../lib/discord';
import { errorResponse, jsonResponse } from '../../../../lib/errors';
import { getTeamRoleStatus, syncUserDiscordRoles } from '../../../../lib/roles';
import { getDataStore } from '../../../../lib/store';

export const POST: APIRoute = async ({ params, locals }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const team = await requireTeamByKey(store, params.key);

    // Conditional DB write: succeeds only if this team currently has no Team Rep.
    const membership = await store.acquireTeamRep({
      teamId: team.id,
      userId: session.userId,
      username: session.username,
      addedBy: session.userId,
    });

    logAuditEvent({
      eventType: 'TEAM_REP_ACQUIRED',
      actorUserId: session.userId,
      teamId: team.id,
    });

    // Keep the DB change even if Discord fails; report the failure so it can be retried.
    const sync = await syncUserDiscordRoles(discord, store, session.userId);
    if (!sync.ok) {
      logAuditEvent({
        eventType: 'DISCORD_SYNC_FAILED',
        actorUserId: session.userId,
        teamId: team.id,
        targetUserId: session.userId,
        reason: sync.error,
      });
    }

    const status = await getTeamRoleStatus(team, session, discord, store);
    return jsonResponse({ ok: true, status, membership, sync });
  } catch (err) {
    return errorResponse(err);
  }
};
