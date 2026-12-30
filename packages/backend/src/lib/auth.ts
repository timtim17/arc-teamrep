import type { DiscordClient } from './discord';
import { ForbiddenError, NotFoundError, UnauthorizedError } from './errors';
import { isOperator, isServerDev } from './roles';
import type { DataStore } from './store';
import type { Team, UserSession } from './types';

export function requireSession(session: UserSession | null | undefined): UserSession {
  if (!session) {
    throw new UnauthorizedError('Please sign in with Discord to continue');
  }
  return session;
}

export async function requireOperator(
  session: UserSession | null | undefined,
  discord: DiscordClient,
): Promise<UserSession> {
  const verified = requireSession(session);
  const member = await discord.getMemberById(verified.userId);
  const currentRoles = member?.roles ?? [];
  const isOp = isOperator(currentRoles);
  const isDev = isServerDev(currentRoles);
  if (!isOp && !isDev) {
    throw new ForbiddenError('Operator or Server Dev privileges are required for this action');
  }
  return {
    ...verified,
    roles: currentRoles,
    isOperator: isOp,
    isServerDev: isDev,
  };
}

export async function requireTeamByKey(store: DataStore, key: string | undefined): Promise<Team> {
  if (!key) {
    throw new NotFoundError('Team not found');
  }
  const team = await store.getTeamByKey(key);
  if (!team) {
    throw new NotFoundError('Team not found');
  }
  return team;
}
