import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../lib/audit';
import { jsonResponse } from '../../../lib/errors';
import { clearSessionCookie } from '../../../lib/session';

export const POST: APIRoute = async ({ cookies, locals }) => {
  if (locals.session) {
    logAuditEvent({
      eventType: 'AUTH_LOGOUT',
      actorUserId: locals.session.userId,
    });
  }
  clearSessionCookie(cookies);
  return jsonResponse({ ok: true });
};
