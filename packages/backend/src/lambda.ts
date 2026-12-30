import { handle } from '@hono/aws-lambda';
import { app } from './app';
import { ensureRuntimeConfig } from './lib/runtime';

const appHandler = handle(app);

export const handler: typeof appHandler = async (event, lambdaContext) => {
  await ensureRuntimeConfig();
  return appHandler(event, lambdaContext);
};
