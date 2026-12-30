import { Hono } from 'hono';
import { syncRolesRequestSchema } from '@arc-team-manager/shared';
import { logAuditEvent } from '../lib/audit';
import { requireSession } from '../lib/auth';
import type { AppEnv } from '../lib/context';
import { getDiscordClient } from '../lib/discord';
import { ForbiddenError, ValidationError } from '../lib/errors';
import { isAdmin, syncUserDiscordRoles } from '../lib/roles';
import { getDataStore } from '../lib/store';

async function readJson(request: Request): Promise<unknown> {
  return await request.json().catch(() => null);
}

export const roleRoutes = new Hono<AppEnv>();

roleRoutes.post('/poc/remove', async (c) => {
  const session = requireSession(c.get('session'));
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

  return c.json({
    ok: true,
    removedFromTeams,
    keptTeamIds,
    sync,
  });
});

roleRoutes.post('/sync', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();

  const rawBody = await readJson(c.req.raw);
  const parsed = syncRolesRequestSchema.safeParse(rawBody ?? {});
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

  return c.json({ ok: sync.ok, sync });
});
