import { Hono, type Context } from 'hono';
import type { AppEnv } from './lib/context';
import { errorResponse } from './lib/errors';
import { getOrCreateCsrfToken, getSession, verifyCsrfToken } from './lib/session';
import { authRoutes } from './routes/auth';
import { healthRoutes } from './routes/health';
import { roleRoutes } from './routes/roles';
import { teamRoutes } from './routes/teams';
import { transferRoutes } from './routes/transfer';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PATHS = new Set(['/api/health']);
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://cdn.discordapp.com",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

function applySecurityHeaders(c: Context<AppEnv>): void {
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
}

export const app = new Hono<AppEnv>();

app.use('*', async (c, next) => {
  const session = await getSession(c);
  const csrfToken = getOrCreateCsrfToken(c);
  c.set('session', session);
  c.set('csrfToken', csrfToken);

  const path = c.req.path;
  if (
    path.startsWith('/api/') &&
    !SAFE_METHODS.has(c.req.method) &&
    !CSRF_EXEMPT_PATHS.has(path)
  ) {
    if (!verifyCsrfToken(c, c.req.raw)) {
      applySecurityHeaders(c);
      return c.json({ error: 'Invalid or missing CSRF token', code: 'CSRF_INVALID' }, 403);
    }
  }

  await next();
  applySecurityHeaders(c);
});

app.route('/api/health', healthRoutes);
app.route('/api/auth', authRoutes);
app.route('/api/teams', teamRoutes);
app.route('/api/roles', roleRoutes);
app.route('/api/transfer', transferRoutes);

app.notFound((c) =>
  c.json({ error: 'Resource not found', code: 'NOT_FOUND' }, 404),
);

app.onError((err, c) => {
  const response = errorResponse(err);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  return response;
});

export default app;
