import type { APIRoute } from 'astro';
import { z } from 'zod';
import { logAuditEvent } from '../../../../../lib/audit';
import { requireSession, requireTeamByKey } from '../../../../../lib/auth';
import { safeEqual } from '../../../../../lib/crypto';
import { getDiscordClient } from '../../../../../lib/discord';
import {
  errorResponse,
  ForbiddenError,
  jsonResponse,
  NotFoundError,
  ValidationError,
} from '../../../../../lib/errors';
import { syncUsersDiscordRoles } from '../../../../../lib/roles';
import { getDataStore } from '../../../../../lib/store';

const ConfirmTransferSchema = z.object({
  token: z.string().min(1, 'Transfer token is required'),
});

export const POST: APIRoute = async ({ params, locals, request }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const team = await requireTeamByKey(store, params.key);

    const rawBody = await request.json().catch(() => null);
    const parsed = ConfirmTransferSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Transfer token is required');
    }

    const pending = await store.getPendingTransfer(team.id);
    if (!pending) {
      throw new NotFoundError('No active transfer found for this team');
    }

    if (!safeEqual(pending.token, parsed.data.token)) {
      throw new ForbiddenError('Invalid transfer token');
    }

    if (pending.fromUserId === session.userId) {
      throw new ValidationError('You are already the current Team Rep');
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
      newTeamRepUserId: session.userId,
      sync: syncResults,
    });
  } catch (err) {
    return errorResponse(err);
  }
};
