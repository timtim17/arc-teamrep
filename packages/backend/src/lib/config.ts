export interface AppConfig {
  appUrl: string;
  discordClientId: string;
  discordClientSecret: string;
  discordBotToken: string;
  discordGuildId: string;
  discordOperatorRoleId: string;
  discordServerDevRoleId: string;
  discordTeamRepRoleId: string;
  discordPocRoleId: string;
  discordAuditChannelId: string;
  discordRedirectUri: string;
  jwtSecret: string;
  csrfSecret: string;
  dataStoreMode: 'memory' | 'dynamodb';
  discordApiMode: 'mock' | 'live';
  dynamoDbEndpoint?: string;
  awsRegion: string;
  teamsTableName: string;
  pendingTransfersTableName: string;
  isProd: boolean;
}

const DEV_JWT_SECRET = 'dev-only-jwt-secret-change-in-production-32bytes';

function getEnv(name: string, fallback = ''): string {
  return process.env[name] ?? fallback;
}

export const SUPPORTED_STAGES = ['prod'] as const;

export function getConfig(): AppConfig {
  const appUrl = getEnv('PUBLIC_APP_URL', 'http://localhost:4321');
  const rawStage = getEnv('STAGE').trim();
  if (rawStage && !(SUPPORTED_STAGES as readonly string[]).includes(rawStage)) {
    throw new Error(
      `Unsupported STAGE "${rawStage}"; supported stages: ${SUPPORTED_STAGES.join(', ')}`,
    );
  }
  const isProd = process.env.NODE_ENV === 'production' || rawStage === 'prod';

  return {
    appUrl,
    discordClientId: getEnv('DISCORD_CLIENT_ID', 'mock-client-id'),
    discordClientSecret: getEnv('DISCORD_CLIENT_SECRET', 'mock-client-secret'),
    discordBotToken: getEnv('DISCORD_BOT_TOKEN', 'mock-bot-token'),
    discordGuildId: getEnv('DISCORD_GUILD_ID', 'mock-guild-id'),
    discordOperatorRoleId: getEnv('DISCORD_OPERATOR_ROLE_ID', 'role-operator'),
    discordServerDevRoleId: getEnv('DISCORD_SERVER_DEV_ROLE_ID', 'role-server-dev'),
    discordTeamRepRoleId: getEnv('DISCORD_TEAM_REP_ROLE_ID', 'role-team-rep'),
    discordPocRoleId: getEnv('DISCORD_POC_ROLE_ID', 'role-poc'),
    discordAuditChannelId: getEnv('DISCORD_AUDIT_CHANNEL_ID', ''),
    discordRedirectUri: getEnv('DISCORD_REDIRECT_URI', `${appUrl}/api/auth/discord/callback`),
    jwtSecret: getEnv('JWT_SECRET', DEV_JWT_SECRET),
    csrfSecret: getEnv('CSRF_SECRET', 'dev-only-csrf-secret-change-in-production-32bytes'),
    dataStoreMode: getEnv('DATA_STORE_MODE', 'memory') === 'dynamodb' ? 'dynamodb' : 'memory',
    discordApiMode: getEnv('DISCORD_API_MODE', 'mock') === 'live' ? 'live' : 'mock',
    dynamoDbEndpoint: getEnv('DYNAMODB_ENDPOINT') || undefined,
    awsRegion: getEnv('AWS_REGION', 'us-east-1'),
    teamsTableName: getEnv('TEAMS_TABLE_NAME', 'arc-team-manager-dev-teams'),
    pendingTransfersTableName: getEnv(
      'PENDING_TRANSFERS_TABLE_NAME',
      'arc-team-manager-dev-pending-transfers',
    ),
    isProd,
  };
}

/**
 * Fail fast at process startup rather than silently serving production traffic
 * with the in-memory store, mock Discord login, or a weak/default JWT secret.
 */
export function assertProductionConfig(config: AppConfig = getConfig()): void {
  if (!config.isProd) return;
  if (config.dataStoreMode !== 'dynamodb') {
    throw new Error(
      'DATA_STORE_MODE=dynamodb is required in production; the memory store is not allowed',
    );
  }
  if (config.discordApiMode !== 'live') {
    throw new Error('DISCORD_API_MODE=live is required in production; mock login is not allowed');
  }
  if (!config.jwtSecret || config.jwtSecret === DEV_JWT_SECRET || config.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to a strong secret in production');
  }
}
