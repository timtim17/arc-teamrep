import type { APIRoute } from 'astro';
import { z } from 'zod';
import { logAuditEvent } from '../../../lib/audit';
import { requireSession } from '../../../lib/auth';
import { getDiscordClient } from '../../../lib/discord';
import { errorResponse, ForbiddenError, jsonResponse, ValidationError } from '../../../lib/errors';
import { isAdmin, syncUserDiscordRoles } from '../../../lib/roles';
import { getDataStore } from '../../../lib/store';

const SyncSchema = z.object({
  userId: z.string().min(1).optional(),
});

export const POST: APIRoute = async ({ locals, request }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();

    const rawBody = await request.json().catch(() => null);
    const parsed = SyncSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid sync request');
    }

    const targetUserId = parsed.data.userId ?? session.userId;
    if (targetUserId !== session.userId) {
      const member = await discord.getMemberById(session.userId);
      const roles = member?.roles ?? session.roles;
      if (!isAdmin(roles)) {
        throw new ForbiddenError('Only Operators or Server Devs can sync another user');
      }
    }

    const sync = await syncUserDiscordRoles(discord, store, targetUserId);
    if (!sync.ok) {
      logAuditEvent({
        eventType: 'DISCORD_SYNC_FAILED',
        actorUserId: session.userId,
        targetUserId,
        reason: sync.error,
      });
    }

    return jsonResponse({ ok: sync.ok, sync });
  } catch (err) {
    return errorResponse(err);
  }
};
