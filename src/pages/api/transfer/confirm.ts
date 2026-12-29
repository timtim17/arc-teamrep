import type { APIRoute } from 'astro';
import { z } from 'zod';
import { logAuditEvent } from '../../../lib/audit';
import { requireSession } from '../../../lib/auth';
import { getConfig } from '../../../lib/config';
import { getDiscordClient } from '../../../lib/discord';
import {
  errorResponse,
  jsonResponse,
  NotFoundError,
  ValidationError,
} from '../../../lib/errors';
import { executeAtomicTeamRepTransfer, isOperator, isServerDev } from '../../../lib/roles';
import { setSessionCookie } from '../../../lib/session';
import { getDataStore } from '../../../lib/store';

const ConfirmTransferSchema = z.object({
  token: z.string().min(1, 'Transfer token is required'),
});

export const POST: APIRoute = async ({ locals, request, cookies }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const config = getConfig();

    const rawBody = await request.json().catch(() => null);
    const parsed = ConfirmTransferSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Transfer token is required');
    }

    const pending = await store.getPendingTransferByToken(parsed.data.token);
    if (!pending) {
      throw new NotFoundError('This transfer link is invalid or has expired');
    }

    if (pending.fromUserId === session.userId) {
      throw new ValidationError('You are already the current Team Rep');
    }

    const team = await store.getTeamById(pending.teamId);
    if (!team) {
      throw new NotFoundError('Team not found');
    }

    const outgoingPOCAssignments = await store.listPOCAssignmentsByUser(pending.fromUserId);
    await executeAtomicTeamRepTransfer(discord, pending.fromUserId, session.userId, {
      removePOCFromOutgoing: outgoingPOCAssignments.length === 0,
    });
    await store.setTeamRep(team.id, session.userId);
    await store.deletePendingTransfer(team.id);

    const updatedRoles = Array.from(
      new Set([...session.roles, config.discordTeamRepRoleId, config.discordPocRoleId]),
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
      eventType: 'TEAM_REP_TRANSFER_COMPLETED',
      actorUserId: session.userId,
      teamId: team.id,
      targetUserId: pending.fromUserId,
    });

    return jsonResponse({ ok: true, teamId: team.id, teamName: team.name, newTeamRepUserId: session.userId });
  } catch (err) {
    return errorResponse(err);
  }
};
