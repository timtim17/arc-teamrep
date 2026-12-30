import type { UserSession } from './types';

export interface AppEnv {
  Variables: {
    session: UserSession | null;
    csrfToken: string;
  };
}
