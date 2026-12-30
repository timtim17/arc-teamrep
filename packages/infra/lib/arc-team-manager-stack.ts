import { join } from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';

const DEFAULT_PROJECT_NAME = 'arc-team-manager';

export enum Stage {
  Prod = 'prod',
}

export function parseStage(value: string | undefined): Stage {
  const trimmed = value?.trim();
  if (!trimmed) return Stage.Prod;
  if ((Object.values(Stage) as string[]).includes(trimmed)) {
    return trimmed as Stage;
  }
  throw new Error(
    `Unsupported stage "${trimmed}"; supported stages: ${Object.values(Stage).join(', ')}`,
  );
}

// Minimal provisioned capacity per table/GSI keeps the total at 5 RCU / 5 WCU,
// well within the 25 RCU / 25 WCU ceiling. DynamoDB burst capacity absorbs bursts.
const PROVISIONED_READ_CAPACITY = 1;
const PROVISIONED_WRITE_CAPACITY = 1;

const SECRET_PARAMETER_MAPPINGS = [
  { envVar: 'SSM_DISCORD_CLIENT_ID_PARAM', parameterSuffix: 'discord/client-id' },
  { envVar: 'SSM_DISCORD_CLIENT_SECRET_PARAM', parameterSuffix: 'discord/client-secret' },
  { envVar: 'SSM_DISCORD_BOT_TOKEN_PARAM', parameterSuffix: 'discord/bot-token' },
  { envVar: 'SSM_DISCORD_GUILD_ID_PARAM', parameterSuffix: 'discord/guild-id' },
  { envVar: 'SSM_DISCORD_OPERATOR_ROLE_ID_PARAM', parameterSuffix: 'discord/operator-role-id' },
  {
    envVar: 'SSM_DISCORD_SERVER_DEV_ROLE_ID_PARAM',
    parameterSuffix: 'discord/server-dev-role-id',
  },
  { envVar: 'SSM_DISCORD_TEAM_REP_ROLE_ID_PARAM', parameterSuffix: 'discord/team-rep-role-id' },
  { envVar: 'SSM_DISCORD_POC_ROLE_ID_PARAM', parameterSuffix: 'discord/poc-role-id' },
  {
    envVar: 'SSM_DISCORD_AUDIT_CHANNEL_ID_PARAM',
    parameterSuffix: 'discord/audit-channel-id',
  },
  { envVar: 'SSM_JWT_SECRET_PARAM', parameterSuffix: 'jwt-secret' },
  { envVar: 'SSM_CSRF_SECRET_PARAM', parameterSuffix: 'csrf-secret' },
] as const;

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://cdn.discordapp.com",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const SPA_REWRITE_CODE = `
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  var lastSegment = uri.substring(uri.lastIndexOf('/') + 1);
  if (lastSegment.indexOf('.') === -1) {
    request.uri = '/index.html';
  }
  return request;
}
`;

export interface ArcTeamManagerStackProps extends cdk.StackProps {
  /** Deployment stage used in resource names and SSM parameter paths. Defaults to prod. */
  stage?: Stage;
  /** Project name used as a prefix for resources and SSM parameter paths. */
  projectName?: string;
  /** Optional custom domain served by CloudFront (DNS stays wherever it is managed today). */
  customDomain?: string;
  /** Existing ACM certificate ARN in us-east-1, required when customDomain is set. */
  certificateArn?: string;
  /** Optional override for the configured public app URL (defaults to https://<domain or distribution>). */
  publicAppUrl?: string;
  /** Built SPA directory; defaults to packages/frontend/dist. */
  frontendDistPath?: string;
  /** Enable the weekly EventBridge role audit schedule. Off until data load and audit channel are ready. */
  enableRoleAuditSchedule?: boolean;
}

export class ArcTeamManagerStack extends cdk.Stack {
  public readonly teamsTable: dynamodb.Table;
  public readonly pendingTransfersTable: dynamodb.Table;
  public readonly apiFunction: NodejsFunction;
  public readonly apiFunctionUrl: lambda.FunctionUrl;
  public readonly frontendBucket: s3.Bucket;
  public readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: ArcTeamManagerStackProps = {}) {
    super(scope, id, props);

    const stage = parseStage(props.stage);
    const projectName = props.projectName?.trim() || DEFAULT_PROJECT_NAME;
    const namePrefix = `${projectName}-${stage}`;
    const ssmPrefix = `/${projectName}/${stage}`;
    const publicAppUrlParameterName = `${ssmPrefix}/public-app-url`;
    const secretParameters = SECRET_PARAMETER_MAPPINGS.map((mapping) => ({
      envVar: mapping.envVar,
      parameterName: `${ssmPrefix}/${mapping.parameterSuffix}`,
    }));

    if (Boolean(props.customDomain) !== Boolean(props.certificateArn)) {
      throw new Error('customDomain and certificateArn must be provided together');
    }
    if (props.customDomain && props.customDomain.includes('://')) {
      throw new Error('customDomain must be a hostname, not a URL');
    }

    const teamsTable = new dynamodb.Table(this, 'TeamsTable', {
      tableName: `${namePrefix}-teams`,
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PROVISIONED,
      readCapacity: PROVISIONED_READ_CAPACITY,
      writeCapacity: PROVISIONED_WRITE_CAPACITY,
      tableClass: dynamodb.TableClass.STANDARD,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    this.teamsTable = teamsTable;

    (teamsTable.node.defaultChild as dynamodb.CfnTable).billingMode = 'PROVISIONED';

    teamsTable.addGlobalSecondaryIndex({
      indexName: 'key-index',
      partitionKey: { name: 'key', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
      readCapacity: PROVISIONED_READ_CAPACITY,
      writeCapacity: PROVISIONED_WRITE_CAPACITY,
    });

    teamsTable.addGlobalSecondaryIndex({
      indexName: 'member-user-index',
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'teamId', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
      readCapacity: PROVISIONED_READ_CAPACITY,
      writeCapacity: PROVISIONED_WRITE_CAPACITY,
    });

    const pendingTransfersTable = new dynamodb.Table(this, 'PendingTransfersTable', {
      tableName: `${namePrefix}-pending-transfers`,
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      timeToLiveAttribute: 'expiresAt',
      billingMode: dynamodb.BillingMode.PROVISIONED,
      readCapacity: PROVISIONED_READ_CAPACITY,
      writeCapacity: PROVISIONED_WRITE_CAPACITY,
      tableClass: dynamodb.TableClass.STANDARD,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    this.pendingTransfersTable = pendingTransfersTable;

    (pendingTransfersTable.node.defaultChild as dynamodb.CfnTable).billingMode = 'PROVISIONED';

    pendingTransfersTable.addGlobalSecondaryIndex({
      indexName: 'token-index',
      partitionKey: { name: 'token', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
      readCapacity: PROVISIONED_READ_CAPACITY,
      writeCapacity: PROVISIONED_WRITE_CAPACITY,
    });

    const apiLogGroup = new logs.LogGroup(this, 'ApiFunctionLogs', {
      logGroupName: `/aws/lambda/${namePrefix}-api`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const repoRoot = join(__dirname, '../../..');
    const apiFunction = new NodejsFunction(this, 'ApiFunction', {
      functionName: `${namePrefix}-api`,
      entry: join(__dirname, '../../backend/src/lambda.ts'),
      projectRoot: repoRoot,
      depsLockFilePath: join(repoRoot, 'bun.lock'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_26_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      timeout: cdk.Duration.seconds(10),
      logGroup: apiLogGroup,
      bundling: {
        minify: true,
        sourceMap: false,
        externalModules: ['@aws-sdk/*'],
      },
      environment: {
        NODE_ENV: 'production',
        STAGE: stage,
        DATA_STORE_MODE: 'dynamodb',
        DISCORD_API_MODE: 'live',
        TEAMS_TABLE_NAME: teamsTable.tableName,
        PENDING_TRANSFERS_TABLE_NAME: pendingTransfersTable.tableName,
        SSM_PUBLIC_APP_URL_PARAM: publicAppUrlParameterName,
        ...Object.fromEntries(
          secretParameters.map((mapping) => [mapping.envVar, mapping.parameterName]),
        ),
      },
    });
    this.apiFunction = apiFunction;

    teamsTable.grantReadWriteData(apiFunction);
    pendingTransfersTable.grantReadWriteData(apiFunction);

    // Grant ssm:GetParameter only on the specific parameters the function reads.
    // Parameter ARNs are built from names so creating the public URL parameter
    // below does not introduce a CloudFront <-> Lambda dependency cycle.
    const parameterArn = (name: string) =>
      cdk.Stack.of(this).formatArn({
        service: 'ssm',
        resource: 'parameter',
        resourceName: name.replace(/^\//, ''),
      });

    apiFunction.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [
          ...secretParameters.map((mapping) => parameterArn(mapping.parameterName)),
          parameterArn(publicAppUrlParameterName),
        ],
      }),
    );

    const apiFunctionUrl = apiFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.AWS_IAM,
    });
    this.apiFunctionUrl = apiFunctionUrl;

    if (props.enableRoleAuditSchedule) {
      new events.Rule(this, 'RoleAuditSchedule', {
        description: 'Weekly Discord role drift audit',
        schedule: events.Schedule.rate(cdk.Duration.days(7)),
        targets: [new targets.LambdaFunction(apiFunction)],
      });
    }

    const frontendBucket = new s3.Bucket(this, 'FrontendBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    this.frontendBucket = frontendBucket;

    const securityHeadersPolicy = new cloudfront.ResponseHeadersPolicy(
      this,
      'SecurityHeadersPolicy',
      {
        responseHeadersPolicyName: `${namePrefix}-security-headers`,
        securityHeadersBehavior: {
          contentSecurityPolicy: {
            contentSecurityPolicy: CONTENT_SECURITY_POLICY,
            override: true,
          },
          contentTypeOptions: { override: true },
          frameOptions: {
            frameOption: cloudfront.HeadersFrameOption.DENY,
            override: true,
          },
          referrerPolicy: {
            referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
            override: true,
          },
          strictTransportSecurity: {
            accessControlMaxAge: cdk.Duration.days(365),
            includeSubdomains: true,
            preload: true,
            override: true,
          },
          xssProtection: {
            protection: true,
            modeBlock: true,
            override: true,
          },
        },
      },
    );

    const spaRewriteFunction = new cloudfront.Function(this, 'SpaRewriteFunction', {
      functionName: `${namePrefix}-spa-rewrite`,
      comment: 'Rewrite extensionless SPA routes to /index.html (default behavior only)',
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(SPA_REWRITE_CODE),
    });

    const certificate = props.certificateArn
      ? acm.Certificate.fromCertificateArn(this, 'CustomDomainCertificate', props.certificateArn)
      : undefined;

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: `${projectName} (${stage})`,
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      ...(props.customDomain
        ? {
            domainNames: [props.customDomain],
            certificate,
          }
        : {}),
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(frontendBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: securityHeadersPolicy,
        compress: true,
        functionAssociations: [
          {
            function: spaRewriteFunction,
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
          },
        ],
      },
      additionalBehaviors: {
        '/api/*': {
          origin: origins.FunctionUrlOrigin.withOriginAccessControl(apiFunctionUrl),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: securityHeadersPolicy,
          compress: true,
        },
      },
    });
    this.distribution = distribution;

    const resolvedPublicAppUrl = (
      props.publicAppUrl ??
      (props.customDomain
        ? `https://${props.customDomain}`
        : `https://${distribution.distributionDomainName}`)
    ).replace(/\/+$/, '');

    new ssm.StringParameter(this, 'PublicAppUrlParameter', {
      parameterName: publicAppUrlParameterName,
      stringValue: resolvedPublicAppUrl,
      description: 'Configured public URL for ARC Discord Team Manager (OAuth redirect base)',
      tier: ssm.ParameterTier.STANDARD,
    });

    new s3deploy.BucketDeployment(this, 'FrontendDeployment', {
      sources: [
        s3deploy.Source.asset(props.frontendDistPath ?? join(__dirname, '../../frontend/dist')),
      ],
      destinationBucket: frontendBucket,
      distribution,
      distributionPaths: ['/*'],
      prune: true,
    });

    new cdk.CfnOutput(this, 'DistributionDomainName', {
      value: distribution.distributionDomainName,
      description: 'CloudFront distribution domain name',
    });
    new cdk.CfnOutput(this, 'PublicAppUrl', {
      value: resolvedPublicAppUrl,
      description: 'Configured public URL (OAuth redirect base)',
    });
    new cdk.CfnOutput(this, 'FrontendBucketName', {
      value: frontendBucket.bucketName,
      description: 'Private S3 bucket holding the built SPA',
    });
    new cdk.CfnOutput(this, 'ApiFunctionUrl', {
      value: apiFunctionUrl.url,
      description: 'IAM-authenticated Lambda Function URL used only by CloudFront OAC',
    });
    new cdk.CfnOutput(this, 'TeamsTableName', {
      value: teamsTable.tableName,
    });
    new cdk.CfnOutput(this, 'PendingTransfersTableName', {
      value: pendingTransfersTable.tableName,
    });
  }
}
