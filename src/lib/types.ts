export interface Team {
  pk: string; // "TEAM#${id}"
  sk: string; // "METADATA"
  id: string; // UUID
  key: string; // URL-safe hash (base64url)
  name: string; // Team display name
  createdAt: string; // ISO timestamp
  discordGuildId: string; // Discord server ID
  createdBy: string; // Discord user ID of creator
  teamRepUserId?: string | null; // Conditional-write guard for the current Team Rep (membership is source of truth)
}

/**
 * Per-(teamId, userId) membership record. DynamoDB is the source of truth for
 * Team Rep and POC membership; Discord roles are a projection of these records.
 */
export interface TeamMembership {
  pk: string; // "TEAM#${teamId}"
  sk: string; // "MEMBER#${userId}"
  teamId: string; // Team ID
  userId: string; // Discord user ID
  username?: string; // Cached display username (non-authoritative)
  isTeamRep: boolean; // Team Rep for this team
  isPOC: boolean; // Point of Contact for this team (always true when isTeamRep is true)
  addedBy: string; // Discord user ID who added this membership
  addedAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
}

export interface TeamMembershipInput {
  teamId: string;
  userId: string;
  username?: string;
  addedBy: string;
  addedAt?: string;
  updatedAt?: string;
}

export interface PendingTransfer {
  pk: string; // "TRANSFER#${teamId}"
  sk: string; // "PENDING"
  teamId: string; // Reference to team
  fromUserId: string; // Current Team Rep Discord ID
  toUserId: string; // New Team Rep Discord ID (or empty when open invite)
  token: string; // Unique confirmation token
  expiresAt: number; // TTL timestamp (epoch seconds)
  createdAt: string; // ISO timestamp
}

export interface UserSession {
  userId: string; // Discord user ID
  username: string; // Discord username
  avatar?: string | null;
  roles: string[]; // Discord role IDs
  isOperator: boolean; // Derived from Operator role
  isServerDev?: boolean; // Derived from Server Dev role
  exp: number; // JWT expiration (epoch seconds)
}

export interface DiscordMember {
  userId: string;
  username: string;
  globalName?: string | null;
  avatar?: string | null;
  roles: string[];
}

export interface TeamRoleStatus {
  team: Pick<Team, 'id' | 'key' | 'name' | 'createdAt'>;
  authenticated: boolean;
  isOperator: boolean;
  isServerDev?: boolean;
  isTeamRep: boolean;
  isPOC: boolean;
  hasTeamRep: boolean;
  canAcquireTeamRep: boolean;
  canManagePOCs: boolean;
  canTransferTeamRep: boolean;
  assignedTeamPOC: boolean;
  pocs: TeamMembership[];
  pendingTransfer: Pick<PendingTransfer, 'fromUserId' | 'toUserId' | 'expiresAt'> | null;
}

export interface DiscordSyncResult {
  userId: string;
  ok: boolean;
  addedRoles: string[];
  removedRoles: string[];
  error?: string;
  retryable?: boolean;
}

export interface AuditEvent {
  eventType:
    | 'TEAM_CREATED'
    | 'TEAM_REP_ACQUIRED'
    | 'TEAM_REP_TRANSFER_INITIATED'
    | 'TEAM_REP_TRANSFER_COMPLETED'
    | 'POC_ADDED'
    | 'POC_REMOVED'
    | 'POC_SELF_REMOVED'
    | 'AUTH_LOGIN'
    | 'AUTH_LOGOUT'
    | 'TEAM_REP_CONFLICT'
    | 'TEAM_REP_REMOVED'
    | 'DISCORD_SYNC_FAILED';
  actorUserId: string;
  teamId?: string;
  targetUserId?: string;
  existingRepUserId?: string;
  reason?: string;
  details?: Record<string, unknown>;
  timestamp: string;
}
