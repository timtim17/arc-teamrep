import { Hono } from 'hono';
import { confirmTransferRequestSchema } from '@arc-team-manager/shared';
import { logAuditEvent } from '../lib/audit';
import { requireSession } from '../lib/auth';
import type { AppEnv } from '../lib/context';
import { getDiscordClient } from '../lib/discord';
import { NotFoundError, ValidationError } from '../lib/errors';
import { syncUsersDiscordRoles } from '../lib/roles';
import { getDataStore } from '../lib/store';
import type { TransferInviteInfo } from '../lib/types';

async function readJson(request: Request): Promise<unknown> {
  return await request.json().catch(() => null);
}

export const transferRoutes = new Hono<AppEnv>();

transferRoutes.post('/confirm', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();

  const rawBody = await readJson(c.req.raw);
  const parsed = confirmTransferRequestSchema.safeParse(rawBody);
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

  return c.json({
    ok: true,
    teamId: team.id,
    teamName: team.name,
    newTeamRepUserId: session.userId,
    sync: syncResults,
  });
});

// Read-only lookup used by the SPA to render /transfer/:token before confirmation.
transferRoutes.get('/:token', async (c) => {
  requireSession(c.get('session'));
  const store = getDataStore();
  const token = c.req.param('token');
  const pending = await store.getPendingTransferByToken(token);
  if (!pending) {
    throw new NotFoundError('This transfer link is invalid or has expired');
  }
  const team = await store.getTeamById(pending.teamId);
  if (!team) {
    throw new NotFoundError('Team not found');
  }
  const body: TransferInviteInfo = {
    team: { key: team.key, name: team.name },
    expiresAt: pending.expiresAt,
    fromUserId: pending.fromUserId,
  };
  return c.json(body);
});
