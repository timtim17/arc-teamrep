import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../../lib/audit';
import { requireSession } from '../../../../lib/auth';
import { getDiscordClient } from '../../../../lib/discord';
import { errorResponse, ForbiddenError, jsonResponse } from '../../../../lib/errors';
import { syncUserDiscordRoles } from '../../../../lib/roles';
import { getDataStore } from '../../../../lib/store';

export const POST: APIRoute = async ({ locals }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();

    const memberships = await store.listMembershipsByUser(session.userId);
    const pocMemberships = memberships.filter((membership) => membership.isPOC);
    const keptTeamIds = pocMemberships
      .filter((membership) => membership.isTeamRep)
      .map((membership) => membership.teamId);
    const removable = pocMemberships.filter((membership) => !membership.isTeamRep);

    if (pocMemberships.length > 0 && removable.length === 0) {
      throw new ForbiddenError(
        'Team Reps are also POCs for their team and cannot remove their own POC membership while they remain Team Rep',
      );
    }

    const removedFromTeams: string[] = [];
    for (const membership of removable) {
      await store.removePOCMembership(membership.teamId, session.userId);
      removedFromTeams.push(membership.teamId);
    }

    const sync = await syncUserDiscordRoles(discord, store, session.userId);
    if (!sync.ok) {
      logAuditEvent({
        eventType: 'DISCORD_SYNC_FAILED',
        actorUserId: session.userId,
        targetUserId: session.userId,
        reason: sync.error,
      });
    }

    logAuditEvent({
      eventType: 'POC_SELF_REMOVED',
      actorUserId: session.userId,
      details: { removedFromTeams, keptTeamIds },
    });

    return jsonResponse({
      ok: true,
      removedFromTeams,
      keptTeamIds,
      sync,
    });
  } catch (err) {
    return errorResponse(err);
  }
};
