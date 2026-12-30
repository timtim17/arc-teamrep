import { getConfig } from './config';
import type { DiscordClient } from './discord';
import { ExternalServiceError, ForbiddenError } from './errors';
import type { DataStore } from './store';
import type {
  DiscordMember,
  DiscordSyncResult,
  Team,
  TeamMembership,
  TeamRoleStatus,
  UserSession,
} from './types';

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

export interface TeamActor {
  session: UserSession;
  membership: TeamMembership | null;
  isTeamRep: boolean;
  isPOC: boolean;
  isOperator: boolean;
  isServerDev: boolean;
  isAdmin: boolean;
}

/**
 * Resolves team-scoped permissions for a specific team.
 * Team Rep/POC status comes ONLY from DynamoDB membership for that team.
 * Operator and Server Dev still come from Discord roles.
 */
function buildTeamActor(
  session: UserSession,
  membership: TeamMembership | null,
  operator = false,
  serverDev = false,
): TeamActor {
  return {
    session,
    membership,
    isTeamRep: membership?.isTeamRep === true,
    isPOC: membership?.isPOC === true,
    isOperator: operator,
    isServerDev: serverDev,
    isAdmin: operator || serverDev,
  };
}

export async function getTeamActor(
  team: Team,
  session: UserSession,
  discord: DiscordClient,
  store: DataStore,
): Promise<TeamActor> {
  const membership = await store.getMembership(team.id, session.userId);
  const member = await discord.getMemberById(session.userId);
  const currentRoles = member?.roles ?? session.roles;
  return buildTeamActor(session, membership, isOperator(currentRoles), isServerDev(currentRoles));
}

export async function requireTeamRepActor(
  team: Team,
  session: UserSession,
  store: DataStore,
  message = 'Only the Team Rep for this team can perform this action',
): Promise<TeamActor> {
  const membership = await store.getMembership(team.id, session.userId);
  const actor = buildTeamActor(session, membership);
  if (!actor.isTeamRep) {
    throw new ForbiddenError(message);
  }
  return actor;
}

export async function requireTeamManagerActor(
  team: Team,
  session: UserSession,
  discord: DiscordClient,
  store: DataStore,
): Promise<TeamActor> {
  const membership = await store.getMembership(team.id, session.userId);
  if (membership?.isTeamRep) {
    return buildTeamActor(session, membership);
  }

  const actor = await getTeamActor(team, session, discord, store);
  if (!actor.isAdmin) {
    throw new ForbiddenError(
      'Only the Team Rep for this team, an Operator, or a Server Dev can manage Points of Contact',
    );
  }
  return actor;
}

/**
 * Verifies user's membership status for a specific team from DynamoDB.
 * Discord is only consulted for Operator/Server Dev roles and never for Team Rep/POC.
 */
export async function getTeamRoleStatus(
  team: Team,
  session: UserSession | null,
  discord: DiscordClient,
  store: DataStore,
): Promise<TeamRoleStatus> {
  const memberships = await store.listMembershipsByTeam(team.id);
  const pocs = memberships.filter((membership) => membership.isPOC);
  const hasTeamRep = memberships.some((membership) => membership.isTeamRep);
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
      hasTeamRep,
      canAcquireTeamRep: false,
      canManagePOCs: false,
      canTransferTeamRep: false,
      assignedTeamPOC: false,
      pocs,
      pendingTransfer: pendingTransfer
        ? {
            fromUserId: pendingTransfer.fromUserId,
            toUserId: pendingTransfer.toUserId,
            expiresAt: pendingTransfer.expiresAt,
          }
        : null,
    };
  }

  const member = await discord.getMemberById(session.userId);
  const currentRoles = member?.roles ?? session.roles;
  const membership = memberships.find((m) => m.userId === session.userId) ?? null;

  const userIsTeamRep = membership?.isTeamRep === true;
  const userIsPOC = membership?.isPOC === true;
  const userIsOperator = isOperator(currentRoles);
  const userIsServerDev = isServerDev(currentRoles);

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
    hasTeamRep,
    canAcquireTeamRep: !hasTeamRep,
    canManagePOCs: userIsTeamRep || userIsOperator || userIsServerDev,
    canTransferTeamRep: userIsTeamRep,
    assignedTeamPOC: userIsPOC,
    pocs,
    pendingTransfer: pendingTransfer
      ? {
          fromUserId: pendingTransfer.fromUserId,
          toUserId: pendingTransfer.toUserId,
          expiresAt: pendingTransfer.expiresAt,
        }
      : null,
  };
}

/**
 * Idempotently projects DynamoDB membership into Discord roles for one user.
 * Only the Team Rep and POC roles are managed here; Operator/Server Dev are untouched.
 * A role is removed only when no team membership for the user still needs it.
 */
export async function syncUserDiscordRoles(
  discord: DiscordClient,
  store: DataStore,
  userId: string,
): Promise<DiscordSyncResult> {
  const addedRoles: string[] = [];
  const removedRoles: string[] = [];

  try {
    const memberships = await store.listMembershipsByUser(userId);
    const needsTeamRep = memberships.some((membership) => membership.isTeamRep);
    const needsPOC = memberships.some((membership) => membership.isPOC);
    const { discordTeamRepRoleId, discordPocRoleId } = getConfig();

    const member = await discord.getMemberById(userId);
    if (!member) {
      throw new ExternalServiceError(`Discord member not found: ${userId}`, 404);
    }

    const currentRoles = new Set(member.roles);
    const desiredRoles: Array<{ roleId: string; needed: boolean }> = [
      { roleId: discordTeamRepRoleId, needed: needsTeamRep },
      { roleId: discordPocRoleId, needed: needsPOC },
    ];

    for (const { roleId, needed } of desiredRoles) {
      if (needed && !currentRoles.has(roleId)) {
        await discord.addRole(userId, roleId);
        addedRoles.push(roleId);
        currentRoles.add(roleId);
      }
    }

    for (const { roleId, needed } of desiredRoles) {
      if (!needed && currentRoles.has(roleId)) {
        await discord.removeRole(userId, roleId);
        removedRoles.push(roleId);
        currentRoles.delete(roleId);
      }
    }

    return { userId, ok: true, addedRoles, removedRoles };
  } catch (err) {
    return {
      userId,
      ok: false,
      addedRoles,
      removedRoles,
      error: err instanceof Error ? err.message : 'Discord role sync failed',
      retryable: true,
    };
  }
}

export async function syncUsersDiscordRoles(
  discord: DiscordClient,
  store: DataStore,
  userIds: string[],
): Promise<DiscordSyncResult[]> {
  const uniqueUserIds = Array.from(new Set(userIds));
  const results: DiscordSyncResult[] = [];
  for (const userId of uniqueUserIds) {
    results.push(await syncUserDiscordRoles(discord, store, userId));
  }
  return results;
}

/**
 * Validates that a POC membership belongs to the specified team before allowing removal.
 */
export async function assertPOCBelongsToTeam(
  store: DataStore,
  teamId: string,
  pocUserId: string,
): Promise<void> {
  const membership = await store.getMembership(teamId, pocUserId);
  if (!membership?.isPOC) {
    throw new ForbiddenError('This Point of Contact is not assigned to your team');
  }
}
