import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../../lib/audit';
import { requireSession } from '../../../../lib/auth';
import { getConfig } from '../../../../lib/config';
import { getDiscordClient } from '../../../../lib/discord';
import { errorResponse, jsonResponse } from '../../../../lib/errors';
import { isOperator, isServerDev } from '../../../../lib/roles';
import { setSessionCookie } from '../../../../lib/session';
import { getDataStore } from '../../../../lib/store';

export const POST: APIRoute = async ({ locals, cookies }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const config = getConfig();

    await discord.removeRole(session.userId, config.discordPocRoleId);

    const assignments = await store.listPOCAssignmentsByUser(session.userId);
    for (const assignment of assignments) {
      await store.removePOCAssignment(assignment.teamId, session.userId);
    }

    const updatedRoles = session.roles.filter((r) => r !== config.discordPocRoleId);
    await setSessionCookie(cookies, {
      userId: session.userId,
      username: session.username,
      avatar: session.avatar,
      roles: updatedRoles,
      isOperator: isOperator(updatedRoles),
      isServerDev: isServerDev(updatedRoles),
    });

    logAuditEvent({
      eventType: 'POC_SELF_REMOVED',
      actorUserId: session.userId,
      details: { removedFromTeams: assignments.map((a) => a.teamId) },
    });

    return jsonResponse({
      ok: true,
      removedFromTeams: assignments.map((a) => a.teamId),
    });
  } catch (err) {
    return errorResponse(err);
  }
};
