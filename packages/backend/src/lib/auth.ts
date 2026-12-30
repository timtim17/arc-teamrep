import { ForbiddenError, NotFoundError, UnauthorizedError } from './errors';
import { isAdmin } from './roles';
import type { DataStore } from './store';
import type { Team, UserSession } from './types';

export function requireSession(session: UserSession | null | undefined): UserSession {
  if (!session) {
    throw new UnauthorizedError('Please sign in with Discord to continue');
  }
  return session;
}

export function requireOperator(session: UserSession | null | undefined): UserSession {
  const verified = requireSession(session);
  if (!verified.isOperator && !verified.isServerDev && !isAdmin(verified.roles)) {
    throw new ForbiddenError('Operator or Server Dev privileges are required for this action');
  }
  return verified;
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
