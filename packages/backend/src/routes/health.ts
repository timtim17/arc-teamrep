import { Hono } from 'hono';
import { getConfig } from '../lib/config';
import type { AppEnv } from '../lib/context';
import type { HealthResponse } from '../lib/types';

export const healthRoutes = new Hono<AppEnv>();

healthRoutes.get('/', (c) => {
  const config = getConfig();
  const body: HealthResponse = {
    status: 'ok',
    dataStoreMode: config.dataStoreMode,
    discordApiMode: config.discordApiMode,
    timestamp: new Date().toISOString(),
  };
  return c.json(body);
});
