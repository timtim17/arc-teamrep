import frontend from '../packages/frontend/index.html';
import { app as apiApp } from '../packages/backend/src/app';

const port = Number(process.env.PORT ?? 4321);

const server = Bun.serve({
  port,
  // Single-process full-stack dev server: Bun bundles the Preact SPA and
  // Hono serves /api directly with the same origin (no proxy hop).
  development: {
    hmr: true,
    console: true,
  },
  routes: {
    '/api/*': (request) => apiApp.fetch(request),
    '/*': frontend,
  },
});

console.log(`[dev] full-stack server listening on ${server.url}`);
