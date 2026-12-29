/// <reference types="astro/client" />

import type { UserSession } from './lib/types';

declare global {
  namespace App {
    interface Locals {
      session: UserSession | null;
      csrfToken: string;
    }
  }
}

export {};
