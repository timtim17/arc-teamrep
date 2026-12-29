import * as cdk from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';

export interface MonitoringStackProps extends cdk.StackProps {
  stage: string;
  apiFunction: lambda.IFunction;
  teamsTable: dynamodb.ITable;
  pendingTransfersTable: dynamodb.ITable;
  distribution: cloudfront.IDistribution;
}

export class MonitoringStack extends cdk.Stack {
  public readonly dashboard: cloudwatch.Dashboard;

  constructor(scope: Construct, id: string, props: MonitoringStackProps) {
    super(scope, id, props);

    const lambdaErrorAlarm = new cloudwatch.Alarm(this, 'ApiLambdaErrorAlarm', {
      alarmName: `arc-team-manager-${props.stage}-api-errors`,
      metric: props.apiFunction.metricErrors({ period: cdk.Duration.minutes(5) }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    const lambdaDurationAlarm = new cloudwatch.Alarm(this, 'ApiLambdaDurationAlarm', {
      alarmName: `arc-team-manager-${props.stage}-api-duration`,
      metric: props.apiFunction.metricDuration({
        period: cdk.Duration.minutes(5),
        statistic: 'p95',
      }),
      threshold: 5000,
      evaluationPeriods: 2,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    this.dashboard = new cloudwatch.Dashboard(this, 'ServiceDashboard', {
      dashboardName: `arc-team-manager-${props.stage}`,
    });

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'API Lambda Invocations & Errors',
        left: [props.apiFunction.metricInvocations(), props.apiFunction.metricErrors()],
        right: [props.apiFunction.metricDuration({ statistic: 'p95' })],
      }),
      new cloudwatch.GraphWidget({
        title: 'DynamoDB Read/Write Capacity',
        left: [
          props.teamsTable.metricConsumedReadCapacityUnits(),
          props.teamsTable.metricConsumedWriteCapacityUnits(),
        ],
        right: [
          props.pendingTransfersTable.metricConsumedReadCapacityUnits(),
          props.pendingTransfersTable.metricConsumedWriteCapacityUnits(),
        ],
      }),
      new cloudwatch.AlarmStatusWidget({
        title: 'Active Alarms',
        alarms: [lambdaErrorAlarm, lambdaDurationAlarm],
      }),
    );

    new cdk.CfnOutput(this, 'DashboardName', {
      value: this.dashboard.dashboardName,
    });
  }
}
