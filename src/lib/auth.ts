import { ForbiddenError, NotFoundError, UnauthorizedError } from './errors';
import { isAdmin } from './roles';
import type { DataStore } from './store';
import type { Team, UserSession } from './types';

export function requireSession(locals: App.Locals): UserSession {
  if (!locals.session) {
    throw new UnauthorizedError('Please sign in with Discord to continue');
  }
  return locals.session;
}

export function requireOperator(locals: App.Locals): UserSession {
  const session = requireSession(locals);
  if (!session.isOperator && !session.isServerDev && !isAdmin(session.roles)) {
    throw new ForbiddenError('Operator or Server Dev privileges are required for this action');
  }
  return session;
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
