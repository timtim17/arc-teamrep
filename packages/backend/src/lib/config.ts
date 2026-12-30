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

function getEnv(name: string, fallback = ''): string {
  return process.env[name] ?? fallback;
}

export function getConfig(): AppConfig {
  // Vite dev server stays on the existing localhost:4321 URL and proxies /api to :3000.
  const appUrl = getEnv('PUBLIC_APP_URL', 'http://localhost:4321');
  const isProd = process.env.NODE_ENV === 'production' || getEnv('STAGE') === 'prod';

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
    discordRedirectUri: getEnv('DISCORD_REDIRECT_URI', `${appUrl}/api/auth/discord/callback`),
    jwtSecret: getEnv('JWT_SECRET', 'dev-only-jwt-secret-change-in-production-32bytes'),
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
 * Production must use DynamoDB. Fail fast at process startup rather than
 * silently serving production traffic from the in-memory store.
 */
export function assertProductionConfig(config: AppConfig = getConfig()): void {
  if (config.isProd && config.dataStoreMode !== 'dynamodb') {
    throw new Error(
      'DATA_STORE_MODE=dynamodb is required in production; the memory store is not allowed',
    );
  }
}
