import index from '../index.html';

const port = Number(process.env.PORT ?? 4321);
const apiTarget = process.env.API_TARGET ?? 'http://localhost:3000';

const server = Bun.serve({
  port,
  // Native Bun HTML-import dev server: on-demand bundling, source maps, HMR.
  development: {
    hmr: true,
    console: true,
  },
  routes: {
    '/api/*': async (request) => {
      const url = new URL(request.url);
      const upstreamUrl = new URL(url.pathname + url.search, apiTarget);
      const headers = new Headers(request.headers);
      headers.delete('host');

      const init: RequestInit = {
        method: request.method,
        headers,
        redirect: 'manual',
      };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = request.body;
      }

      const upstream = await fetch(upstreamUrl, init);
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: upstream.headers,
      });
    },
    '/*': index,
  },
});

console.log(`[frontend] dev server listening on ${server.url}`);
