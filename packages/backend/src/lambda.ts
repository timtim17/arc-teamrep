import { handle } from 'hono/aws-lambda';
import { app } from './app';
import { assertProductionConfig } from './lib/config';

assertProductionConfig();

export const handler = handle(app);
