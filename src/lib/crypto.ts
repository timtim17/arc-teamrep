import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Generates a cryptographically secure, URL-safe unique key for a team.
 * Uses 16 bytes (128 bits) of entropy encoded as base64url (22 characters).
 */
export function generateTeamKey(): string {
  return randomBytes(16).toString('base64url');
}

export function generateId(): string {
  return randomUUID();
}

export function generateToken(byteLength = 24): string {
  return randomBytes(byteLength).toString('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}
