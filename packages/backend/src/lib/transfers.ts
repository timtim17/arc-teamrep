import { logAuditEvent } from './audit';
import type { DiscordClient } from './discord';
import { ValidationError } from './errors';
import { syncUsersDiscordRoles } from './roles';
import type { DataStore } from './store';
import type { DiscordSyncResult, PendingTransfer, Team, UserSession } from './types';

export async function completePendingTransfer(options: {
  team: Team;
  pending: PendingTransfer;
  session: UserSession;
  store: DataStore;
  discord: DiscordClient;
}): Promise<DiscordSyncResult[]> {
  const { team, pending, session, store, discord } = options;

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

  return syncResults;
}
