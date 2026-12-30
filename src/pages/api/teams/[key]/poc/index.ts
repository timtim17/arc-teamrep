import type { APIRoute } from 'astro';
import { z } from 'zod';
import { logAuditEvent } from '../../../../../lib/audit';
import { requireSession, requireTeamByKey } from '../../../../../lib/auth';
import { getDiscordClient } from '../../../../../lib/discord';
import {
  errorResponse,
  jsonResponse,
  NotFoundError,
  ValidationError,
} from '../../../../../lib/errors';
import { requireTeamManagerActor, syncUserDiscordRoles } from '../../../../../lib/roles';
import { getDataStore } from '../../../../../lib/store';

const AddPOCSchema = z.object({
  username: z.string().trim().min(1, 'Discord username is required').max(64),
});

export const POST: APIRoute = async ({ params, locals, request }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const team = await requireTeamByKey(store, params.key);

    // Team Rep is authorized from DynamoDB membership for this team; admins from Discord roles.
    await requireTeamManagerActor(team, session, discord, store);

    const rawBody = await request.json().catch(() => null);
    const parsed = AddPOCSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Discord username is required');
    }

    const target = await discord.findMemberByUsername(parsed.data.username);
    if (!target) {
      throw new NotFoundError(`Discord user "${parsed.data.username}" was not found in the server`);
    }

    const membership = await store.addPOCMembership({
      teamId: team.id,
      userId: target.userId,
      username: target.username,
      addedBy: session.userId,
    });

    logAuditEvent({
      eventType: 'POC_ADDED',
      actorUserId: session.userId,
      teamId: team.id,
      targetUserId: target.userId,
      details: { username: target.username },
    });

    const sync = await syncUserDiscordRoles(discord, store, target.userId);
    if (!sync.ok) {
      logAuditEvent({
        eventType: 'DISCORD_SYNC_FAILED',
        actorUserId: session.userId,
        teamId: team.id,
        targetUserId: target.userId,
        reason: sync.error,
      });
    }

    return jsonResponse({ poc: membership, sync }, 201);
  } catch (err) {
    return errorResponse(err);
  }
};
