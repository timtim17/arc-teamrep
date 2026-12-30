import { serve } from '@hono/node-server';
import { app } from './app';
import { assertProductionConfig } from './lib/config';

assertProductionConfig();

const port = Number(process.env.PORT ?? 3000);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`ARC Team Manager API listening on http://localhost:${info.port}`);
});
