import { handle } from '@hono/aws-lambda';
import { app } from './app';
import { getDiscordClient } from './lib/discord';
import { runScheduledRoleAudit } from './lib/role-audit';
import { ensureRuntimeConfig } from './lib/runtime';
import { getDataStore } from './lib/store';

const appHandler = handle(app);

function isScheduledEvent(event: unknown): boolean {
  if (!event || typeof event !== 'object') return false;
  const record = event as { source?: unknown; 'detail-type'?: unknown };
  return record.source === 'aws.events' || record['detail-type'] === 'Scheduled Event';
}

export const handler: typeof appHandler = async (event, lambdaContext) => {
  await ensureRuntimeConfig();
  if (isScheduledEvent(event)) {
    const report = await runScheduledRoleAudit({
      store: getDataStore(),
      discord: getDiscordClient(),
    });
    return {
      statusCode: 200,
      body: JSON.stringify({ ok: true, drift: report.drift.length }),
    } as Awaited<ReturnType<typeof appHandler>>;
  }
  return appHandler(event, lambdaContext);
};
