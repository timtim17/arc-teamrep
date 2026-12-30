import type { APIRoute } from 'astro';
import { z } from 'zod';
import { logAuditEvent } from '../../../lib/audit';
import { requireSession } from '../../../lib/auth';
import { getDiscordClient } from '../../../lib/discord';
import {
  errorResponse,
  jsonResponse,
  NotFoundError,
  ValidationError,
} from '../../../lib/errors';
import { syncUsersDiscordRoles } from '../../../lib/roles';
import { getDataStore } from '../../../lib/store';

const ConfirmTransferSchema = z.object({
  token: z.string().min(1, 'Transfer token is required'),
});

export const POST: APIRoute = async ({ locals, request }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();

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

    // Conditional DB write: succeeds only if pending.fromUserId is still rep.
    await store.transferTeamRep(team.id, pending.fromUserId, {
      teamId: team.id,
      userId: session.userId,
      username: session.username,
      addedBy: session.userId,
    });
    await store.deletePendingTransfer(team.id);

    const syncResults = await syncUsersDiscordRoles(discord, store, [
      pending.fromUserId,
      session.userId,
    ]);
    for (const sync of syncResults.filter((result) => !result.ok)) {
      logAuditEvent({
        eventType: 'DISCORD_SYNC_FAILED',
        actorUserId: session.userId,
        teamId: team.id,
        targetUserId: sync.userId,
        reason: sync.error,
      });
    }

    logAuditEvent({
      eventType: 'TEAM_REP_TRANSFER_COMPLETED',
      actorUserId: session.userId,
      teamId: team.id,
      targetUserId: pending.fromUserId,
    });

    return jsonResponse({
      ok: true,
      teamId: team.id,
      teamName: team.name,
      newTeamRepUserId: session.userId,
      sync: syncResults,
    });
  } catch (err) {
    return errorResponse(err);
  }
};
