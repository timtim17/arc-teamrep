import type { APIRoute } from 'astro';
import { z } from 'zod';
import { logAuditEvent } from '../../../../../lib/audit';
import { requireSession, requireTeamByKey } from '../../../../../lib/auth';
import { getConfig } from '../../../../../lib/config';
import { getDiscordClient } from '../../../../../lib/discord';
import {
  errorResponse,
  ForbiddenError,
  jsonResponse,
  NotFoundError,
  ValidationError,
} from '../../../../../lib/errors';
import { isAdmin, isTeamRep } from '../../../../../lib/roles';
import { getDataStore } from '../../../../../lib/store';
import type { POCAssignment } from '../../../../../lib/types';

const AddPOCSchema = z.object({
  username: z.string().trim().min(1, 'Discord username is required').max(64),
});

export const POST: APIRoute = async ({ params, locals, request }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const config = getConfig();
    const team = await requireTeamByKey(store, params.key);

    const actor = await discord.getMemberById(session.userId);
    const actorRoles = actor?.roles ?? session.roles;
    if (!isTeamRep(actorRoles) && !isAdmin(actorRoles)) {
      throw new ForbiddenError('Only Team Reps, Operators, or Server Devs can manage Points of Contact');
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = AddPOCSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Discord username is required');
    }

    const target = await discord.findMemberByUsername(parsed.data.username);
    if (!target) {
      throw new NotFoundError(`Discord user "${parsed.data.username}" was not found in the server`);
    }

    await discord.addRole(target.userId, config.discordPocRoleId);

    const assignment: POCAssignment = {
      pk: `TEAM#${team.id}`,
      sk: `POC#${target.userId}`,
      teamId: team.id,
      userId: target.userId,
      username: target.username,
      addedBy: session.userId,
      addedAt: new Date().toISOString(),
    };

    await store.addPOCAssignment(assignment);

    logAuditEvent({
      eventType: 'POC_ADDED',
      actorUserId: session.userId,
      teamId: team.id,
      targetUserId: target.userId,
      details: { username: target.username },
    });

    return jsonResponse({ poc: assignment }, 201);
  } catch (err) {
    return errorResponse(err);
  }
};
