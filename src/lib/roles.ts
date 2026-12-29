import { getConfig } from './config';
import type { DiscordClient } from './discord';
import { ForbiddenError } from './errors';
import type { DataStore } from './store';
import type { DiscordMember, Team, TeamRoleStatus, UserSession } from './types';

export function hasRole(memberOrRoles: DiscordMember | string[], roleId: string): boolean {
  const roles = Array.isArray(memberOrRoles) ? memberOrRoles : memberOrRoles.roles;
  return roles.includes(roleId);
}

export function isOperator(roles: string[]): boolean {
  return hasRole(roles, getConfig().discordOperatorRoleId);
}

export function isServerDev(roles: string[]): boolean {
  return hasRole(roles, getConfig().discordServerDevRoleId);
}

export function isAdmin(roles: string[]): boolean {
  return isOperator(roles) || isServerDev(roles);
}

export function isTeamRep(roles: string[]): boolean {
  return hasRole(roles, getConfig().discordTeamRepRoleId);
}

export function isPOC(roles: string[]): boolean {
  return hasRole(roles, getConfig().discordPocRoleId);
}

/**
 * Verifies user's current role status for a team against live/mock Discord API.
 * Discord roles are always the source of truth (Requirement 2.6, 3.1, 3.2).
 */
export async function getTeamRoleStatus(
  team: Team,
  session: UserSession | null,
  discord: DiscordClient,
  store: DataStore,
): Promise<TeamRoleStatus> {
  const pocs = await store.listPOCsByTeam(team.id);
  const pendingTransfer = await store.getPendingTransfer(team.id);

  if (!session) {
    return {
      team: {
        id: team.id,
        key: team.key,
        name: team.name,
        createdAt: team.createdAt,
      },
      authenticated: false,
      isOperator: false,
      isServerDev: false,
      isTeamRep: false,
      isPOC: false,
      canAcquireTeamRep: false,
      canManagePOCs: false,
      canTransferTeamRep: false,
      assignedTeamPOC: false,
      pocs,
      pendingTransfer: pendingTransfer
        ? {
            fromUserId: pendingTransfer.fromUserId,
            toUserId: pendingTransfer.toUserId,
            token: pendingTransfer.token,
            expiresAt: pendingTransfer.expiresAt,
          }
        : null,
    };
  }

  const member = await discord.getMemberById(session.userId);
  const currentRoles = member?.roles ?? session.roles;
  const userIsOperator = isOperator(currentRoles);
  const userIsServerDev = isServerDev(currentRoles);
  const userIsTeamRep = isTeamRep(currentRoles);
  const userIsPOC = isPOC(currentRoles);
  const assignedTeamPOC = pocs.some((p) => p.userId === session.userId);

  return {
    team: {
      id: team.id,
      key: team.key,
      name: team.name,
      createdAt: team.createdAt,
    },
    authenticated: true,
    isOperator: userIsOperator,
    isServerDev: userIsServerDev,
    isTeamRep: userIsTeamRep,
    isPOC: userIsPOC,
    canAcquireTeamRep: !userIsTeamRep,
    canManagePOCs: userIsTeamRep || userIsOperator || userIsServerDev,
    canTransferTeamRep: userIsTeamRep,
    assignedTeamPOC,
    pocs,
    pendingTransfer: pendingTransfer
      ? {
          fromUserId: pendingTransfer.fromUserId,
          toUserId: pendingTransfer.toUserId,
          token: pendingTransfer.token,
          expiresAt: pendingTransfer.expiresAt,
        }
      : null,
  };
}

/**
 * Executes a Team Rep transfer as an atomic operation:
 * removes the Team Rep role from the current holder and adds it to the new holder.
 * If adding to the new holder fails, rolls back by re-adding the role to the old holder.
 */
export async function executeAtomicTeamRepTransfer(
  discord: DiscordClient,
  fromUserId: string,
  toUserId: string,
  options?: { removePOCFromOutgoing?: boolean },
): Promise<void> {
  const { discordTeamRepRoleId, discordPocRoleId } = getConfig();

  const fromMember = await discord.getMemberById(fromUserId);
  if (!fromMember || !isTeamRep(fromMember.roles)) {
    throw new ForbiddenError('Current holder no longer has the Team Rep role');
  }

  const shouldRemovePOC = Boolean(
    options?.removePOCFromOutgoing && isPOC(fromMember.roles),
  );

  await discord.removeRole(fromUserId, discordTeamRepRoleId);
  if (shouldRemovePOC) {
    await discord.removeRole(fromUserId, discordPocRoleId);
  }

  try {
    await discord.addRole(toUserId, discordTeamRepRoleId);
    await discord.addRole(toUserId, discordPocRoleId);
  } catch (err) {
    // Best-effort rollback to preserve atomicity
    try {
      await discord.addRole(fromUserId, discordTeamRepRoleId);
      if (shouldRemovePOC) {
        await discord.addRole(fromUserId, discordPocRoleId);
      }
    } catch (rollbackErr) {
      console.error('Failed to roll back Team Rep role transfer:', rollbackErr);
    }
    throw err;
  }
}

/**
 * Validates that a POC assignment belongs to the specified team before allowing removal.
 */
export async function assertPOCBelongsToTeam(
  store: DataStore,
  teamId: string,
  pocUserId: string,
): Promise<void> {
  const assignment = await store.getPOCAssignment(teamId, pocUserId);
  if (!assignment) {
    throw new ForbiddenError('This Point of Contact is not assigned to your team');
  }
}
