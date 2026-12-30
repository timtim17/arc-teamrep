import * as cdk from 'aws-cdk-lib';
import { ArcTeamManagerStack, parseStage } from '../lib/arc-team-manager-stack';

const app = new cdk.App();

function contextOrEnv(key: string, envVar: string): string | undefined {
  const contextValue = app.node.tryGetContext(key);
  if (typeof contextValue === 'string' && contextValue.trim()) return contextValue.trim();
  const envValue = process.env[envVar]?.trim();
  return envValue || undefined;
}

const stage = parseStage(contextOrEnv('stage', 'ARC_STAGE'));
const projectName = contextOrEnv('projectName', 'ARC_PROJECT_NAME') ?? 'arc-team-manager';
const customDomain = contextOrEnv('customDomain', 'ARC_CUSTOM_DOMAIN');
const certificateArn = contextOrEnv('certificateArn', 'ARC_CERTIFICATE_ARN');
const publicAppUrl = contextOrEnv('publicAppUrl', 'ARC_PUBLIC_APP_URL');
const enableRoleAuditSchedule = ['true', '1', 'yes'].includes(
  (contextOrEnv('enableRoleAuditSchedule', 'ARC_ENABLE_ROLE_AUDIT') ?? '').toLowerCase(),
);

new ArcTeamManagerStack(app, `ArcTeamManager-${stage}`, {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: 'us-east-2',
  },
  description: `ARC Discord Team Manager ${stage} infrastructure (frugal, us-east-2)`,
  stage,
  projectName,
  customDomain,
  certificateArn,
  publicAppUrl,
  enableRoleAuditSchedule,
});
