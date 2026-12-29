import * as cdk from 'aws-cdk-lib';
import { AuthStack } from '../lib/auth-stack';
import { BackendStack } from '../lib/backend-stack';
import { FrontendStack } from '../lib/frontend-stack';
import { MonitoringStack } from '../lib/monitoring-stack';

const app = new cdk.App();

const stage = (app.node.tryGetContext('stage') as string) || 'dev';
const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION || 'us-east-2',
};

const stackPrefix = `ArcTeamManager-${stage}`;

const authStack = new AuthStack(app, `${stackPrefix}-Auth`, {
  env,
  stage,
  description: `ARC Discord Team Manager auth secrets (${stage})`,
});

const backendStack = new BackendStack(app, `${stackPrefix}-Backend`, {
  env,
  stage,
  discordSecret: authStack.discordSecret,
  description: `ARC Discord Team Manager backend, DynamoDB, and API (${stage})`,
});

const frontendStack = new FrontendStack(app, `${stackPrefix}-Frontend`, {
  env,
  stage,
  apiUrl: backendStack.apiUrl,
  description: `ARC Discord Team Manager frontend S3 + CloudFront (${stage})`,
});

new MonitoringStack(app, `${stackPrefix}-Monitoring`, {
  env,
  stage,
  apiFunction: backendStack.apiFunction,
  teamsTable: backendStack.teamsTable,
  pendingTransfersTable: backendStack.pendingTransfersTable,
  distribution: frontendStack.distribution,
  description: `ARC Discord Team Manager CloudWatch monitoring (${stage})`,
});
