import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../../../lib/audit';
import { requireSession, requireTeamByKey } from '../../../../../lib/auth';
import { getConfig } from '../../../../../lib/config';
import { getDiscordClient } from '../../../../../lib/discord';
import { errorResponse, ForbiddenError, jsonResponse, ValidationError } from '../../../../../lib/errors';
import { assertPOCBelongsToTeam, isAdmin, isTeamRep } from '../../../../../lib/roles';
import { getDataStore } from '../../../../../lib/store';

export const DELETE: APIRoute = async ({ params, locals }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const config = getConfig();
    const team = await requireTeamByKey(store, params.key);

    const targetUserId = params.userId;
    if (!targetUserId) {
      throw new ValidationError('POC user ID is required');
    }

    const actor = await discord.getMemberById(session.userId);
    const actorRoles = actor?.roles ?? session.roles;
    if (!isTeamRep(actorRoles) && !isAdmin(actorRoles)) {
      throw new ForbiddenError('Only Team Reps, Operators, or Server Devs can remove Points of Contact');
    }

    // Security check (Req 6.1, 6.2): Ensure this POC belongs to this team
    await assertPOCBelongsToTeam(store, team.id, targetUserId);

    await discord.removeRole(targetUserId, config.discordPocRoleId);
    await store.removePOCAssignment(team.id, targetUserId);

    logAuditEvent({
      eventType: 'POC_REMOVED',
      actorUserId: session.userId,
      teamId: team.id,
      targetUserId,
    });

    return jsonResponse({ ok: true, teamId: team.id, removedUserId: targetUserId });
  } catch (err) {
    return errorResponse(err);
  }
};
