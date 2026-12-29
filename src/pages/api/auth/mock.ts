import type { APIRoute } from 'astro';
import { z } from 'zod';
import { logAuditEvent } from '../../../lib/audit';
import { getConfig } from '../../../lib/config';
import { getDiscordClient } from '../../../lib/discord';
import { errorResponse, ForbiddenError, jsonResponse, ValidationError } from '../../../lib/errors';
import { buildSessionFromMember, setSessionCookie } from '../../../lib/session';

const MockLoginSchema = z.object({
  userId: z.string().min(1),
});

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    const config = getConfig();
    if (config.discordApiMode !== 'mock') {
      throw new ForbiddenError('Mock login is disabled outside mock mode');
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = MockLoginSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError('userId is required');
    }

    const discord = getDiscordClient();
    const member = await discord.getMemberById(parsed.data.userId);
    if (!member) {
      throw new ValidationError('Unknown mock Discord user');
    }

    const sessionPayload = buildSessionFromMember(member);
    await setSessionCookie(cookies, sessionPayload);

    logAuditEvent({
      eventType: 'AUTH_LOGIN',
      actorUserId: member.userId,
      details: { username: member.username, mock: true },
    });

    return jsonResponse({ ok: true, user: sessionPayload });
  } catch (err) {
    return errorResponse(err);
  }
};
