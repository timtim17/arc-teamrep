import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'bun:test';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { ArcTeamManagerStack, Stage, parseStage } from '../lib/arc-team-manager-stack';

const ACCOUNT = '123456789012';
const REGION = 'us-east-2';
const CERTIFICATE_ARN = `arn:aws:acm:us-east-1:${ACCOUNT}:certificate/test-certificate`;
const FRONTEND_FIXTURE = join(import.meta.dir, 'fixtures', 'frontend');

interface StackOverrides {
  customDomain?: string;
  certificateArn?: string;
  publicAppUrl?: string;
  enableRoleAuditSchedule?: boolean;
}

function synthTemplate(overrides: StackOverrides = {}): Template {
  const app = new cdk.App();
  const stack = new ArcTeamManagerStack(app, 'TestArcTeamManager', {
    env: { account: ACCOUNT, region: REGION },
    stage: Stage.Prod,
    projectName: 'arc-team-manager',
    customDomain: 'teamrep.example.org',
    certificateArn: CERTIFICATE_ARN,
    frontendDistPath: FRONTEND_FIXTURE,
    ...overrides,
  });
  return Template.fromStack(stack);
}

function resourceEntries(template: Template): Array<[string, Record<string, any>]> {
  return Object.entries(template.toJSON().Resources);
}

describe('ArcTeamManagerStack', () => {
  let template: Template;

  beforeAll(() => {
    template = synthTemplate();
  });

  it('uses an IAM-auth Function URL and grants CloudFront both invoke permissions', () => {
    template.hasResourceProperties('AWS::Lambda::Url', {
      AuthType: 'AWS_IAM',
    });

    template.hasResourceProperties('AWS::Lambda::Permission', {
      Action: 'lambda:InvokeFunctionUrl',
      Principal: 'cloudfront.amazonaws.com',
    });
    template.hasResourceProperties('AWS::Lambda::Permission', {
      Action: 'lambda:InvokeFunction',
      Principal: 'cloudfront.amazonaws.com',
      InvokedViaFunctionUrl: true,
    });

    template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 2);
  });

  it('configures the Lambda function with frugal runtime settings and SSM parameter names', () => {
    const lambda = Object.values(template.findResources('AWS::Lambda::Function')).find(
      (resource) => resource.Properties?.Handler === 'index.handler',
    );
    expect(lambda).toBeDefined();
    expect(lambda!.Properties.Runtime).toBe('nodejs26.x');
    expect(lambda!.Properties.Architectures).toEqual(['arm64']);
    expect(lambda!.Properties.MemorySize).toBe(512);
    expect(lambda!.Properties.Timeout).toBe(10);

    const env = lambda!.Properties.Environment.Variables;
    expect(env.NODE_ENV).toBe('production');
    expect(env.STAGE).toBe('prod');
    expect(env.DATA_STORE_MODE).toBe('dynamodb');
    expect(env.DISCORD_API_MODE).toBe('live');

    const expectedSsmParams: Record<string, string> = {
      SSM_PUBLIC_APP_URL_PARAM: '/arc-team-manager/prod/public-app-url',
      SSM_DISCORD_CLIENT_ID_PARAM: '/arc-team-manager/prod/discord/client-id',
      SSM_DISCORD_CLIENT_SECRET_PARAM: '/arc-team-manager/prod/discord/client-secret',
      SSM_DISCORD_BOT_TOKEN_PARAM: '/arc-team-manager/prod/discord/bot-token',
      SSM_DISCORD_GUILD_ID_PARAM: '/arc-team-manager/prod/discord/guild-id',
      SSM_DISCORD_OPERATOR_ROLE_ID_PARAM: '/arc-team-manager/prod/discord/operator-role-id',
      SSM_DISCORD_SERVER_DEV_ROLE_ID_PARAM: '/arc-team-manager/prod/discord/server-dev-role-id',
      SSM_DISCORD_TEAM_REP_ROLE_ID_PARAM: '/arc-team-manager/prod/discord/team-rep-role-id',
      SSM_DISCORD_POC_ROLE_ID_PARAM: '/arc-team-manager/prod/discord/poc-role-id',
      SSM_DISCORD_AUDIT_CHANNEL_ID_PARAM: '/arc-team-manager/prod/discord/audit-channel-id',
      SSM_JWT_SECRET_PARAM: '/arc-team-manager/prod/jwt-secret',
      SSM_CSRF_SECRET_PARAM: '/arc-team-manager/prod/csrf-secret',
    };
    for (const [envVar, parameterName] of Object.entries(expectedSsmParams)) {
      expect(env[envVar]).toBe(parameterName);
    }
  });

  it('routes /api/* without caching or SPA rewrites and keeps SPA rewrite on the default behavior', () => {
    const distribution = Object.values(template.findResources('AWS::CloudFront::Distribution'))[0]!;
    const config = distribution.Properties.DistributionConfig;

    expect(config.DefaultCacheBehavior.FunctionAssociations).toHaveLength(1);
    expect(config.DefaultCacheBehavior.ViewerProtocolPolicy).toBe('redirect-to-https');

    const apiBehavior = config.CacheBehaviors.find(
      (behavior: Record<string, unknown>) => behavior.PathPattern === '/api/*',
    );
    expect(apiBehavior).toBeDefined();
    expect(apiBehavior.FunctionAssociations).toBeUndefined();
    expect(apiBehavior.CachePolicyId).toBe(cloudfront.CachePolicy.CACHING_DISABLED.cachePolicyId);
    expect(apiBehavior.OriginRequestPolicyId).toBe(
      cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER.originRequestPolicyId,
    );
    expect(apiBehavior.AllowedMethods).toEqual(
      expect.arrayContaining(['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE']),
    );
    expect(apiBehavior.ResponseHeadersPolicyId).toEqual(
      config.DefaultCacheBehavior.ResponseHeadersPolicyId,
    );
  });

  it('applies the security headers policy to SPA and API responses', () => {
    template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: {
        SecurityHeadersConfig: {
          ContentSecurityPolicy: {
            ContentSecurityPolicy: Match.stringLikeRegexp(
              "default-src 'self';.*frame-ancestors 'none';.*object-src 'none'",
            ),
            Override: true,
          },
          ContentTypeOptions: { Override: true },
          FrameOptions: { FrameOption: 'DENY', Override: true },
          ReferrerPolicy: {
            ReferrerPolicy: 'strict-origin-when-cross-origin',
            Override: true,
          },
          StrictTransportSecurity: {
            AccessControlMaxAgeSec: 31536000,
            IncludeSubdomains: true,
            Preload: true,
            Override: true,
          },
          XSSProtection: { Protection: true, ModeBlock: true, Override: true },
        },
      },
    });
  });

  it('keeps DynamoDB provisioned capacity within 25 RCU / 25 WCU across tables and GSIs', () => {
    const tables = Object.values(template.findResources('AWS::DynamoDB::Table'));
    expect(tables).toHaveLength(2);

    let totalRcu = 0;
    let totalWcu = 0;
    for (const table of tables) {
      const props = table.Properties;
      expect(props.BillingMode).toBe('PROVISIONED');
      expect(props.TableClass).toBe('STANDARD');
      totalRcu += props.ProvisionedThroughput.ReadCapacityUnits;
      totalWcu += props.ProvisionedThroughput.WriteCapacityUnits;
      for (const index of props.GlobalSecondaryIndexes ?? []) {
        totalRcu += index.ProvisionedThroughput.ReadCapacityUnits;
        totalWcu += index.ProvisionedThroughput.WriteCapacityUnits;
      }
    }

    expect(totalRcu).toBeLessThanOrEqual(25);
    expect(totalWcu).toBeLessThanOrEqual(25);
    expect(totalRcu).toBeGreaterThan(0);
    expect(totalWcu).toBeGreaterThan(0);
  });

  it('grants ssm:GetParameter only on the exact configured parameters', () => {
    const policies = Object.values(template.findResources('AWS::IAM::Policy'));
    const ssmStatements = policies.flatMap((policy) =>
      (policy.Properties.PolicyDocument.Statement as Array<Record<string, unknown>>).filter(
        (statement) =>
          statement.Action === 'ssm:GetParameter' ||
          (Array.isArray(statement.Action) && statement.Action.includes('ssm:GetParameter')),
      ),
    );
    expect(ssmStatements).toHaveLength(1);
    expect(ssmStatements[0]!.Effect).toBe('Allow');

    const resources = (ssmStatements[0]!.Resource ?? ssmStatements[0]!.Resources) as unknown[];
    expect(resources).toHaveLength(12);
    const parameterNames = resources.map((resource) => {
      const text = typeof resource === 'string' ? resource : JSON.stringify(resource);
      expect(text).toContain(`:ssm:${REGION}:${ACCOUNT}:parameter/`);
      const match = text.match(/parameter\/(arc-team-manager\/prod\/[^"]+)/);
      expect(match).not.toBeNull();
      return match![1];
    });
    expect(parameterNames.sort()).toEqual(
      [
        'arc-team-manager/prod/csrf-secret',
        'arc-team-manager/prod/discord/audit-channel-id',
        'arc-team-manager/prod/discord/bot-token',
        'arc-team-manager/prod/discord/client-id',
        'arc-team-manager/prod/discord/client-secret',
        'arc-team-manager/prod/discord/guild-id',
        'arc-team-manager/prod/discord/operator-role-id',
        'arc-team-manager/prod/discord/poc-role-id',
        'arc-team-manager/prod/discord/server-dev-role-id',
        'arc-team-manager/prod/discord/team-rep-role-id',
        'arc-team-manager/prod/jwt-secret',
        'arc-team-manager/prod/public-app-url',
      ].sort(),
    );
  });

  it('keeps the SPA bucket private and SSL-only and retains production resources', () => {
    const bucket = Object.values(template.findResources('AWS::S3::Bucket'))[0]!;
    expect(bucket.DeletionPolicy).toBe('Retain');
    expect(bucket.Properties.PublicAccessBlockConfiguration).toEqual({
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    });
    expect(bucket.Properties.BucketEncryption).toBeDefined();

    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Deny',
            Condition: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ]),
      },
    });

    for (const table of Object.values(template.findResources('AWS::DynamoDB::Table'))) {
      expect(table.DeletionPolicy).toBe('Retain');
    }

    const logGroup = Object.values(template.findResources('AWS::Logs::LogGroup'))[0]!;
    expect(logGroup.Properties.RetentionInDays).toBe(14);
    expect(logGroup.DeletionPolicy).toBe('Retain');
  });

  it('creates only the public app URL String parameter and avoids forbidden infrastructure', () => {
    const ssmParameters = Object.values(template.findResources('AWS::SSM::Parameter'));
    expect(ssmParameters).toHaveLength(1);
    expect(ssmParameters[0]!.Properties).toMatchObject({
      Name: '/arc-team-manager/prod/public-app-url',
      Type: 'String',
      Tier: 'Standard',
      Value: 'https://teamrep.example.org',
    });

    const forbiddenTypes = new Set([
      'AWS::ApiGateway::RestApi',
      'AWS::ApiGatewayV2::Api',
      'AWS::SecretsManager::Secret',
      'AWS::WAFv2::WebACL',
      'AWS::EC2::VPC',
      'AWS::EC2::NatGateway',
    ]);
    for (const [, resource] of resourceEntries(template)) {
      expect(forbiddenTypes.has(resource.Type)).toBe(false);
    }
  });

  it('keeps the weekly role audit schedule off by default and enables it explicitly', () => {
    expect(Object.keys(template.findResources('AWS::Events::Rule'))).toHaveLength(0);

    const auditTemplate = synthTemplate({ enableRoleAuditSchedule: true });
    auditTemplate.hasResourceProperties('AWS::Events::Rule', {
      ScheduleExpression: 'rate(7 days)',
      State: 'ENABLED',
      Targets: Match.arrayWith([
        Match.objectLike({
          Arn: Match.anyValue(),
          Id: Match.anyValue(),
        }),
      ]),
    });
  });

  it('accepts only known stages and rejects typos or aliases', () => {
    expect(parseStage(undefined)).toBe(Stage.Prod);
    expect(parseStage('prod')).toBe(Stage.Prod);
    expect(() => parseStage('production')).toThrow(/Unsupported stage "production"/);
    expect(() => parseStage('prdo')).toThrow(/supported stages: prod/);
  });

  it('keeps custom domain and certificate paired', () => {
    expect(() =>
      synthTemplate({ customDomain: 'teamrep.example.org', certificateArn: undefined }),
    ).toThrow(/customDomain and certificateArn must be provided together/);
    expect(() => synthTemplate({ customDomain: 'https://teamrep.example.org' })).toThrow(
      /customDomain must be a hostname, not a URL/,
    );
  });
});
