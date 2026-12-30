import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

export interface SecretParameterMapping {
  envVar: string;
  parameterEnvVar: string;
}

/**
 * Runtime secrets live in SSM Parameter Store as standard SecureString values
 * encrypted with the AWS-managed alias/aws/ssm key. The Lambda receives only
 * the parameter names; values are fetched once per cold start and cached.
 */
export const SECRET_PARAMETER_MAPPINGS: readonly SecretParameterMapping[] = [
  { envVar: 'DISCORD_CLIENT_ID', parameterEnvVar: 'SSM_DISCORD_CLIENT_ID_PARAM' },
  { envVar: 'DISCORD_CLIENT_SECRET', parameterEnvVar: 'SSM_DISCORD_CLIENT_SECRET_PARAM' },
  { envVar: 'DISCORD_BOT_TOKEN', parameterEnvVar: 'SSM_DISCORD_BOT_TOKEN_PARAM' },
  { envVar: 'DISCORD_GUILD_ID', parameterEnvVar: 'SSM_DISCORD_GUILD_ID_PARAM' },
  { envVar: 'DISCORD_OPERATOR_ROLE_ID', parameterEnvVar: 'SSM_DISCORD_OPERATOR_ROLE_ID_PARAM' },
  {
    envVar: 'DISCORD_SERVER_DEV_ROLE_ID',
    parameterEnvVar: 'SSM_DISCORD_SERVER_DEV_ROLE_ID_PARAM',
  },
  { envVar: 'DISCORD_TEAM_REP_ROLE_ID', parameterEnvVar: 'SSM_DISCORD_TEAM_REP_ROLE_ID_PARAM' },
  { envVar: 'DISCORD_POC_ROLE_ID', parameterEnvVar: 'SSM_DISCORD_POC_ROLE_ID_PARAM' },
  {
    envVar: 'DISCORD_AUDIT_CHANNEL_ID',
    parameterEnvVar: 'SSM_DISCORD_AUDIT_CHANNEL_ID_PARAM',
  },
  { envVar: 'JWT_SECRET', parameterEnvVar: 'SSM_JWT_SECRET_PARAM' },
  { envVar: 'CSRF_SECRET', parameterEnvVar: 'SSM_CSRF_SECRET_PARAM' },
] as const;

export const SSM_PUBLIC_APP_URL_PARAM_ENV = 'SSM_PUBLIC_APP_URL_PARAM';

export interface SsmClientLike {
  send(command: GetParameterCommand): Promise<{ Parameter?: { Value?: string } }>;
}

let cachedValues: Promise<Record<string, string>> | null = null;

export function resetSsmSecretsCache(): void {
  cachedValues = null;
}

async function fetchParameter(client: SsmClientLike, name: string): Promise<string> {
  const response = await client.send(
    new GetParameterCommand({
      Name: name,
      WithDecryption: true,
    }),
  );
  const value = response.Parameter?.Value;
  if (value === undefined || value === null) {
    throw new Error(`SSM parameter "${name}" has no value`);
  }
  return value;
}

export async function loadSecretsFromSsm(
  options: { client?: SsmClientLike; env?: NodeJS.ProcessEnv } = {},
): Promise<void> {
  const env = options.env ?? process.env;
  const isProd = env.NODE_ENV === 'production' || env.STAGE === 'prod';

  const missingParamEnvVars = SECRET_PARAMETER_MAPPINGS.filter(
    (mapping) => !env[mapping.parameterEnvVar],
  ).map((mapping) => mapping.parameterEnvVar);

  if (isProd && missingParamEnvVars.length > 0) {
    throw new Error(
      `Missing SSM parameter environment variables in production: ${missingParamEnvVars.join(', ')}`,
    );
  }
  if (isProd && !env[SSM_PUBLIC_APP_URL_PARAM_ENV]) {
    throw new Error(
      `Missing SSM parameter environment variable in production: ${SSM_PUBLIC_APP_URL_PARAM_ENV}`,
    );
  }

  const configuredEntries = SECRET_PARAMETER_MAPPINGS.filter((mapping) =>
    Boolean(env[mapping.parameterEnvVar]),
  ).map((mapping) => ({
    envVar: mapping.envVar,
    parameterName: env[mapping.parameterEnvVar]!,
  }));
  const publicAppUrlParamName = env[SSM_PUBLIC_APP_URL_PARAM_ENV];

  if (configuredEntries.length === 0 && !publicAppUrlParamName) {
    return;
  }

  if (!cachedValues) {
    const client: SsmClientLike =
      options.client ?? new SSMClient({ region: env.AWS_REGION ?? 'us-east-2' });

    const names = [
      ...configuredEntries.map((entry) => entry.parameterName),
      ...(publicAppUrlParamName ? [publicAppUrlParamName] : []),
    ];

    cachedValues = (async () => {
      const values = await Promise.all(names.map((name) => fetchParameter(client, name)));
      const result: Record<string, string> = {};
      names.forEach((name, index) => {
        result[name] = values[index]!;
      });
      return result;
    })().catch((err) => {
      cachedValues = null;
      throw err;
    });
  }

  const values = await cachedValues;
  for (const entry of configuredEntries) {
    env[entry.envVar] = values[entry.parameterName]!;
  }

  if (publicAppUrlParamName) {
    const publicAppUrl = values[publicAppUrlParamName]!.replace(/\/+$/, '');
    env.PUBLIC_APP_URL = publicAppUrl;
    if (!env.DISCORD_REDIRECT_URI) {
      env.DISCORD_REDIRECT_URI = `${publicAppUrl}/api/auth/discord/callback`;
    }
  }
}
