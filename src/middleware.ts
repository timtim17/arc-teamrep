import { defineMiddleware } from 'astro:middleware';
import { jsonResponse } from './lib/errors';
import { getOrCreateCsrfToken, getSession, verifyCsrfToken } from './lib/session';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PATHS = new Set(['/api/health']);

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, cookies, locals, url } = context;

  locals.session = await getSession(cookies);
  locals.csrfToken = getOrCreateCsrfToken(cookies);

  const isApi = url.pathname.startsWith('/api/');
  if (isApi && !SAFE_METHODS.has(request.method) && !CSRF_EXEMPT_PATHS.has(url.pathname)) {
    if (!verifyCsrfToken(cookies, request)) {
      return jsonResponse(
        { error: 'Invalid or missing CSRF token', code: 'CSRF_INVALID' },
        403,
      );
    }
  }

  const response = await next();

  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  return response;
});
