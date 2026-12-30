import { Hono } from 'hono';
import {
  addPocRequestSchema,
  confirmTransferRequestSchema,
  createTeamRequestSchema,
} from '@arc-team-manager/shared';
import { logAuditEvent } from '../lib/audit';
import { requireOperator, requireSession, requireTeamByKey } from '../lib/auth';
import { getConfig } from '../lib/config';
import type { AppEnv } from '../lib/context';
import { generateId, generateTeamKey, generateToken, safeEqual } from '../lib/crypto';
import { getDiscordClient } from '../lib/discord';
import { ForbiddenError, NotFoundError, ValidationError } from '../lib/errors';
import {
  assertPOCBelongsToTeam,
  getTeamRoleStatus,
  requireTeamManagerActor,
  requireTeamRepActor,
  syncUserDiscordRoles,
  syncUsersDiscordRoles,
} from '../lib/roles';
import { getDataStore } from '../lib/store';
import type { PendingTransfer, Team, TransferInitiation } from '../lib/types';

const TRANSFER_TTL_SECONDS = 60 * 60 * 24; // 24 hours

async function readJson(request: Request): Promise<unknown> {
  return await request.json().catch(() => null);
}

export const teamRoutes = new Hono<AppEnv>();

teamRoutes.get('/', async (c) => {
  await requireOperator(c.get('session'), getDiscordClient());
  const store = getDataStore();
  const teams = await store.listTeams();
  const config = getConfig();

  const enriched = await Promise.all(
    teams.map(async (team) => {
      const memberships = await store.listMembershipsByTeam(team.id);
      const pocCount = memberships.filter((membership) => membership.isPOC).length;
      return {
        ...team,
        url: `${config.appUrl}/teams/${team.key}`,
        path: `/teams/${team.key}`,
        pocCount,
      };
    }),
  );

  return c.json({ teams: enriched });
});

teamRoutes.post('/', async (c) => {
  const session = await requireOperator(c.get('session'), getDiscordClient());
  const rawBody = await readJson(c.req.raw);
  const parsed = createTeamRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid team name');
  }

  const store = getDataStore();
  const config = getConfig();
  const id = generateId();
  const key = generateTeamKey();

  const team: Team = {
    pk: `TEAM#${id}`,
    sk: 'METADATA',
    id,
    key,
    name: parsed.data.name,
    createdAt: new Date().toISOString(),
    discordGuildId: config.discordGuildId,
    createdBy: session.userId,
  };

  await store.createTeam(team);

  logAuditEvent({
    eventType: 'TEAM_CREATED',
    actorUserId: session.userId,
    teamId: team.id,
    details: { name: team.name, key: team.key },
  });

  return c.json(
    {
      team: {
        ...team,
        url: `${config.appUrl}/teams/${team.key}`,
        path: `/teams/${team.key}`,
      },
    },
    201,
  );
});

teamRoutes.get('/:key', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();
  const team = await requireTeamByKey(store, c.req.param('key'));
  const status = await getTeamRoleStatus(team, session, discord, store);
  return c.json(status);
});

teamRoutes.get('/:key/status', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();
  const team = await requireTeamByKey(store, c.req.param('key'));
  const status = await getTeamRoleStatus(team, session, discord, store);
  return c.json(status);
});

teamRoutes.post('/:key/acquire', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();
  const team = await requireTeamByKey(store, c.req.param('key'));

  // Conditional DB write: succeeds only if this team currently has no Team Rep.
  const membership = await store.acquireTeamRep({
    teamId: team.id,
    userId: session.userId,
    username: session.username,
    addedBy: session.userId,
  });

  logAuditEvent({
    eventType: 'TEAM_REP_ACQUIRED',
    actorUserId: session.userId,
    teamId: team.id,
  });

  // Keep the DB change even if Discord fails; report the failure so it can be retried.
  const sync = await syncUserDiscordRoles(discord, store, session.userId);
  if (!sync.ok) {
    logAuditEvent({
      eventType: 'DISCORD_SYNC_FAILED',
      actorUserId: session.userId,
      teamId: team.id,
      targetUserId: session.userId,
      reason: sync.error,
    });
  }

  const status = await getTeamRoleStatus(team, session, discord, store);
  return c.json({ ok: true, status, membership, sync });
});

function buildTransferInitiation(transfer: PendingTransfer): TransferInitiation {
  const config = getConfig();
  const transferPath = `/transfer/${encodeURIComponent(transfer.token)}`;
  return {
    teamId: transfer.teamId,
    fromUserId: transfer.fromUserId,
    token: transfer.token,
    expiresAt: transfer.expiresAt,
    transferPath,
    transferUrl: `${config.appUrl}${transferPath}`,
  };
}

// Read-only lookup used by the SPA transfer page to display an active link
// without replacing it on page load. Only the current Team Rep may read it.
teamRoutes.get('/:key/transfer', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();
  const team = await requireTeamByKey(store, c.req.param('key'));

  await requireTeamRepActor(team, session, discord, store);

  const pending = await store.getPendingTransfer(team.id);
  return c.json({ transfer: pending ? buildTransferInitiation(pending) : null });
});

teamRoutes.post('/:key/transfer', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();
  const team = await requireTeamByKey(store, c.req.param('key'));

  // Authorize against DynamoDB membership for this specific team.
  await requireTeamRepActor(team, session, discord, store);

  const nowSeconds = Math.floor(Date.now() / 1000);
  const token = generateToken(24);
  const transfer: PendingTransfer = {
    pk: `TRANSFER#${team.id}`,
    sk: 'PENDING',
    teamId: team.id,
    fromUserId: session.userId,
    toUserId: '',
    token,
    expiresAt: nowSeconds + TRANSFER_TTL_SECONDS,
    createdAt: new Date().toISOString(),
  };

  await store.savePendingTransfer(transfer);

  logAuditEvent({
    eventType: 'TEAM_REP_TRANSFER_INITIATED',
    actorUserId: session.userId,
    teamId: team.id,
  });

  return c.json({ transfer: buildTransferInitiation(transfer) }, 201);
});

teamRoutes.post('/:key/transfer/confirm', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();
  const team = await requireTeamByKey(store, c.req.param('key'));

  const rawBody = await readJson(c.req.raw);
  const parsed = confirmTransferRequestSchema.safeParse(rawBody);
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

  return c.json({
    ok: true,
    teamId: team.id,
    newTeamRepUserId: session.userId,
    sync: syncResults,
  });
});

teamRoutes.post('/:key/poc', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();
  const team = await requireTeamByKey(store, c.req.param('key'));

  // Team Rep is authorized from DynamoDB membership for this team; admins from Discord roles.
  await requireTeamManagerActor(team, session, discord, store);

  const rawBody = await readJson(c.req.raw);
  const parsed = addPocRequestSchema.safeParse(rawBody);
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

  return c.json({ poc: membership, sync }, 201);
});

teamRoutes.delete('/:key/poc/:userId', async (c) => {
  const session = requireSession(c.get('session'));
  const store = getDataStore();
  const discord = getDiscordClient();
  const team = await requireTeamByKey(store, c.req.param('key'));

  const targetUserId = c.req.param('userId');
  if (!targetUserId) {
    throw new ValidationError('POC user ID is required');
  }

  // Team Rep is authorized from DynamoDB membership for this team; admins from Discord roles.
  await requireTeamManagerActor(team, session, discord, store);

  // Security check (Req 6.1, 6.2): Ensure this POC belongs to this team
  await assertPOCBelongsToTeam(store, team.id, targetUserId);

  // Store enforces role invariant: a Team Rep cannot remove their own POC membership.
  await store.removePOCMembership(team.id, targetUserId);

  logAuditEvent({
    eventType: 'POC_REMOVED',
    actorUserId: session.userId,
    teamId: team.id,
    targetUserId,
  });

  const sync = await syncUserDiscordRoles(discord, store, targetUserId);
  if (!sync.ok) {
    logAuditEvent({
      eventType: 'DISCORD_SYNC_FAILED',
      actorUserId: session.userId,
      teamId: team.id,
      targetUserId,
      reason: sync.error,
    });
  }

  return c.json({
    ok: true,
    teamId: team.id,
    removedUserId: targetUserId,
    sync,
  });
});
