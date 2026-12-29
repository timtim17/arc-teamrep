import * as cdk from 'aws-cdk-lib';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export interface AuthStackProps extends cdk.StackProps {
  stage: string;
}

export class AuthStack extends cdk.Stack {
  public readonly discordSecret: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props: AuthStackProps) {
    super(scope, id, props);

    const isProd = props.stage === 'prod';

    this.discordSecret = new secretsmanager.Secret(this, 'DiscordSecrets', {
      secretName: `arc-team-manager/${props.stage}/discord`,
      description: 'Discord OAuth client credentials, bot token, and session signing secrets',
      generateSecretString: {
        secretStringTemplate: JSON.stringify({
          DISCORD_CLIENT_ID: 'REPLACE_IN_SECRETS_MANAGER',
          DISCORD_CLIENT_SECRET: 'REPLACE_IN_SECRETS_MANAGER',
          DISCORD_BOT_TOKEN: 'REPLACE_IN_SECRETS_MANAGER',
          DISCORD_GUILD_ID: 'REPLACE_IN_SECRETS_MANAGER',
          DISCORD_OPERATOR_ROLE_ID: 'REPLACE_IN_SECRETS_MANAGER',
          DISCORD_SERVER_DEV_ROLE_ID: 'REPLACE_IN_SECRETS_MANAGER',
          DISCORD_TEAM_REP_ROLE_ID: 'REPLACE_IN_SECRETS_MANAGER',
          DISCORD_POC_ROLE_ID: 'REPLACE_IN_SECRETS_MANAGER',
        }),
        generateStringKey: 'JWT_SECRET',
        excludePunctuation: true,
        passwordLength: 48,
      },
      removalPolicy: isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
    });

    new cdk.CfnOutput(this, 'DiscordSecretArn', {
      value: this.discordSecret.secretArn,
      description: 'ARN of the Secrets Manager secret storing Discord credentials',
    });
  }
}
