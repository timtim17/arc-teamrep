import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../../../lib/audit';
import { requireSession, requireTeamByKey } from '../../../../../lib/auth';
import { getDiscordClient } from '../../../../../lib/discord';
import { errorResponse, jsonResponse, ValidationError } from '../../../../../lib/errors';
import {
  assertPOCBelongsToTeam,
  requireTeamManagerActor,
  syncUserDiscordRoles,
} from '../../../../../lib/roles';
import { getDataStore } from '../../../../../lib/store';

export const DELETE: APIRoute = async ({ params, locals }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const team = await requireTeamByKey(store, params.key);

    const targetUserId = params.userId;
    if (!targetUserId) {
      throw new ValidationError('POC user ID is required');
    }

    // Team Rep is authorized from DynamoDB membership for this team; admins from Discord roles.
    await requireTeamManagerActor(team, session, discord, store);

    // Security check (Req 6.1, 6.2): Ensure this POC belongs to this team
    await assertPOCBelongsToTeam(store, team.id, targetUserId);

    // Store enforces role invariant: a Team Rep cannot remove their own POC membership.
    await store.removePOCMembership(team.id, targetUserId);

    logAuditEvent({
      eventType: 'POC_REMOVED',
      actorUserId: session.userId,
      teamId: team.id,
      targetUserId,
    });

    const sync = await syncUserDiscordRoles(discord, store, targetUserId);
    if (!sync.ok) {
      logAuditEvent({
        eventType: 'DISCORD_SYNC_FAILED',
        actorUserId: session.userId,
        teamId: team.id,
        targetUserId,
        reason: sync.error,
      });
    }

    return jsonResponse({
      ok: true,
      teamId: team.id,
      removedUserId: targetUserId,
      sync,
    });
  } catch (err) {
    return errorResponse(err);
  }
};
