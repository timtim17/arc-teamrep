import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { SignJWT, jwtVerify } from 'jose';
import { getConfig } from './config';
import { generateToken, safeEqual } from './crypto';
import { isOperator, isServerDev } from './roles';
import type { DiscordMember, UserSession } from './types';

export const SESSION_COOKIE_NAME = 'arc_session';
export const OAUTH_STATE_COOKIE_NAME = 'arc_oauth_state';
export const CSRF_COOKIE_NAME = 'arc_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SESSION_DURATION_SECONDS = 60 * 60 * 24; // 24 hours

function getJwtKey(): Uint8Array {
  return new TextEncoder().encode(getConfig().jwtSecret);
}

export function buildSessionFromMember(member: DiscordMember): Omit<UserSession, 'exp'> {
  return {
    userId: member.userId,
    username: member.username,
    avatar: member.avatar ?? null,
    roles: member.roles,
    isOperator: isOperator(member.roles),
    isServerDev: isServerDev(member.roles),
  };
}

export async function signSessionToken(payload: Omit<UserSession, 'exp'>): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DURATION_SECONDS;
  return new SignJWT({
    ...payload,
    exp,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(getJwtKey());
}

export async function verifySessionToken(token: string): Promise<UserSession | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey(), {
      algorithms: ['HS256'],
    });
    if (typeof payload.userId !== 'string' || typeof payload.username !== 'string') {
      return null;
    }
    return {
      userId: payload.userId,
      username: payload.username,
      avatar: typeof payload.avatar === 'string' ? payload.avatar : null,
      roles: Array.isArray(payload.roles) ? payload.roles.map(String) : [],
      isOperator: Boolean(payload.isOperator),
      isServerDev: Boolean(payload.isServerDev),
      exp: Number(payload.exp ?? 0),
    };
  } catch {
    return null;
  }
}

export async function getSession(c: Context): Promise<UserSession | null> {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) return null;
  return verifySessionToken(token);
}

export async function setSessionCookie(
  c: Context,
  payload: Omit<UserSession, 'exp'>,
): Promise<void> {
  const token = await signSessionToken(payload);
  const config = getConfig();
  setCookie(c, SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'Lax',
    maxAge: SESSION_DURATION_SECONDS,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
}

export function issueOAuthState(c: Context): string {
  const state = generateToken(24);
  const config = getConfig();
  setCookie(c, OAUTH_STATE_COOKIE_NAME, state, {
    path: '/',
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'Lax',
    maxAge: 600, // 10 minutes
  });
  return state;
}

export function consumeOAuthState(c: Context, state: string | null): boolean {
  const expected = getCookie(c, OAUTH_STATE_COOKIE_NAME);
  deleteCookie(c, OAUTH_STATE_COOKIE_NAME, { path: '/' });
  if (!expected || !state) return false;
  return safeEqual(expected, state);
}

export function getOrCreateCsrfToken(c: Context): string {
  const existing = getCookie(c, CSRF_COOKIE_NAME);
  if (existing) return existing;

  const token = generateToken(24);
  const config = getConfig();
  setCookie(c, CSRF_COOKIE_NAME, token, {
    path: '/',
    httpOnly: false, // Must be readable by client JS to echo in X-CSRF-Token header
    secure: config.isProd,
    sameSite: 'Lax',
    maxAge: SESSION_DURATION_SECONDS,
  });
  return token;
}

export function verifyCsrfToken(c: Context, request: Request): boolean {
  const cookieToken = getCookie(c, CSRF_COOKIE_NAME);
  const headerToken = request.headers.get(CSRF_HEADER_NAME);
  if (!cookieToken || !headerToken) return false;
  return safeEqual(cookieToken, headerToken);
}
