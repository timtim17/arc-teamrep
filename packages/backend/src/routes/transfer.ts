import { Hono } from 'hono';
import { confirmTransferRequestSchema } from '@arc-team-manager/shared';
import { requireSession } from '../lib/auth';
import type { AppEnv } from '../lib/context';
import { getDiscordClient } from '../lib/discord';
import { NotFoundError, ValidationError } from '../lib/errors';
import { getDataStore } from '../lib/store';
import { completePendingTransfer } from '../lib/transfers';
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

  const team = await store.getTeamById(pending.teamId);
  if (!team) {
    throw new NotFoundError('Team not found');
  }

  const syncResults = await completePendingTransfer({ team, pending, session, store, discord });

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
