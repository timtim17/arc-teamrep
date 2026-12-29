import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../../lib/audit';
import { requireSession, requireTeamByKey } from '../../../../lib/auth';
import { getConfig } from '../../../../lib/config';
import { getDiscordClient } from '../../../../lib/discord';
import { errorResponse, jsonResponse } from '../../../../lib/errors';
import { getTeamRoleStatus, isOperator, isServerDev, isTeamRep } from '../../../../lib/roles';
import { setSessionCookie } from '../../../../lib/session';
import { getDataStore } from '../../../../lib/store';

export const POST: APIRoute = async ({ params, locals, cookies }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const config = getConfig();
    const team = await requireTeamByKey(store, params.key);

    const member = await discord.getMemberById(session.userId);
    const currentRoles = member?.roles ?? session.roles;

    if (!isTeamRep(currentRoles)) {
      await discord.addRole(session.userId, config.discordTeamRepRoleId);
      await discord.addRole(session.userId, config.discordPocRoleId);
      const updatedRoles = Array.from(
        new Set([...currentRoles, config.discordTeamRepRoleId, config.discordPocRoleId]),
      );

      await setSessionCookie(cookies, {
        userId: session.userId,
        username: session.username,
        avatar: session.avatar,
        roles: updatedRoles,
        isOperator: isOperator(updatedRoles),
        isServerDev: isServerDev(updatedRoles),
      });

      logAuditEvent({
        eventType: 'TEAM_REP_ACQUIRED',
        actorUserId: session.userId,
        teamId: team.id,
      });
    }

    await store.setTeamRep(team.id, session.userId);

    const status = await getTeamRoleStatus(
      team,
      {
        ...session,
        roles: Array.from(
          new Set([...currentRoles, config.discordTeamRepRoleId, config.discordPocRoleId]),
        ),
      },
      discord,
      store,
    );
    return jsonResponse({ ok: true, status });
  } catch (err) {
    return errorResponse(err);
  }
};
