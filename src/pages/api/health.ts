import type { APIRoute } from 'astro';
import { getConfig } from '../../lib/config';
import { jsonResponse } from '../../lib/errors';

export const GET: APIRoute = async () => {
  const config = getConfig();
  return jsonResponse({
    status: 'ok',
    dataStoreMode: config.dataStoreMode,
    discordApiMode: config.discordApiMode,
    timestamp: new Date().toISOString(),
  });
};
