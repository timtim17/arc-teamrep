import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as apigwv2Integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export interface BackendStackProps extends cdk.StackProps {
  stage: string;
  discordSecret: secretsmanager.ISecret;
}

export class BackendStack extends cdk.Stack {
  public readonly teamsTable: dynamodb.Table;
  public readonly pendingTransfersTable: dynamodb.Table;
  public readonly apiFunction: lambda.Function;
  public readonly httpApi: apigwv2.HttpApi;
  public readonly apiUrl: string;

  constructor(scope: Construct, id: string, props: BackendStackProps) {
    super(scope, id, props);

    const isProd = props.stage === 'prod';
    const removalPolicy = isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY;

    // Single-table design for Team metadata (PK: TEAM#<id>, SK: METADATA)
    // and POC assignments (PK: TEAM#<teamId>, SK: POC#<userId>)
    this.teamsTable = new dynamodb.Table(this, 'TeamsTable', {
      tableName: `arc-team-manager-${props.stage}-teams`,
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: isProd },
      removalPolicy,
    });

    // Lookup a team directly by its unique URL key
    this.teamsTable.addGlobalSecondaryIndex({
      indexName: 'key-index',
      partitionKey: { name: 'key', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // Lookup all teams a POC belongs to (used for self-removal & audit)
    this.teamsTable.addGlobalSecondaryIndex({
      indexName: 'poc-user-index',
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'teamId', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // Lookup teams currently represented by a Team Rep (non-authoritative UI shortcut)
    this.teamsTable.addGlobalSecondaryIndex({
      indexName: 'rep-user-index',
      partitionKey: { name: 'teamRepUserId', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // Time-limited Team Rep transfer state with TTL
    this.pendingTransfersTable = new dynamodb.Table(this, 'PendingTransfersTable', {
      tableName: `arc-team-manager-${props.stage}-pending-transfers`,
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      timeToLiveAttribute: 'expiresAt',
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      removalPolicy,
    });

    // Lookup a pending transfer directly by its one-time token (/transfer/:token)
    this.pendingTransfersTable.addGlobalSecondaryIndex({
      indexName: 'token-index',
      partitionKey: { name: 'token', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    const apiLogGroup = new logs.LogGroup(this, 'ApiFunctionLogs', {
      logGroupName: `/aws/lambda/arc-team-manager-${props.stage}-api`,
      retention: isProd ? logs.RetentionDays.ONE_MONTH : logs.RetentionDays.ONE_WEEK,
      removalPolicy,
    });

    // Placeholder inline Lambda handler for initial synth/bootstrap.
    // Production deployment bundles the Astro standalone server / Lambda Web Adapter artifact.
    this.apiFunction = new lambda.Function(this, 'ApiFunction', {
      functionName: `arc-team-manager-${props.stage}-api`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: 'index.handler',
      code: lambda.Code.fromInline(`
        exports.handler = async (event) => {
          const path = event.rawPath || event.path || '/';
          if (path === '/api/health') {
            return {
              statusCode: 200,
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ status: 'ok', stage: process.env.STAGE }),
            };
          }
          return {
            statusCode: 503,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ error: 'Deploy built Astro server bundle to enable full API' }),
          };
        };
      `),
      memorySize: 512,
      timeout: cdk.Duration.seconds(15),
      logGroup: apiLogGroup,
      environment: {
        STAGE: props.stage,
        DATA_STORE_MODE: 'dynamodb',
        DISCORD_API_MODE: 'live',
        TEAMS_TABLE_NAME: this.teamsTable.tableName,
        PENDING_TRANSFERS_TABLE_NAME: this.pendingTransfersTable.tableName,
        DISCORD_SECRET_ARN: props.discordSecret.secretArn,
      },
    });

    // Least-privilege IAM permissions
    this.teamsTable.grantReadWriteData(this.apiFunction);
    this.pendingTransfersTable.grantReadWriteData(this.apiFunction);
    props.discordSecret.grantRead(this.apiFunction);

    const lambdaIntegration = new apigwv2Integrations.HttpLambdaIntegration(
      'ApiLambdaIntegration',
      this.apiFunction,
    );

    this.httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
      apiName: `arc-team-manager-${props.stage}-api`,
      description: 'HTTP API for ARC Discord Team Manager',
      defaultIntegration: lambdaIntegration,
      corsPreflight: {
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.DELETE,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowHeaders: ['content-type', 'x-csrf-token'],
        allowCredentials: false,
      },
    });

    this.httpApi.addRoutes({
      path: '/api/{proxy+}',
      methods: [apigwv2.HttpMethod.ANY],
      integration: lambdaIntegration,
    });

    this.apiUrl = this.httpApi.apiEndpoint;

    new cdk.CfnOutput(this, 'ApiEndpoint', {
      value: this.apiUrl,
      description: 'HTTP API Gateway endpoint URL',
    });

    new cdk.CfnOutput(this, 'TeamsTableName', {
      value: this.teamsTable.tableName,
    });

    new cdk.CfnOutput(this, 'PendingTransfersTableName', {
      value: this.pendingTransfersTable.tableName,
    });
  }
}
