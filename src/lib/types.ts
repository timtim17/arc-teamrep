export interface Team {
  pk: string; // "TEAM#${id}"
  sk: string; // "METADATA"
  id: string; // UUID
  key: string; // URL-safe hash (base64url)
  name: string; // Team display name
  createdAt: string; // ISO timestamp
  discordGuildId: string; // Discord server ID
  createdBy: string; // Discord user ID of creator
  teamRepUserId?: string; // Non-authoritative shortcut for listing a rep's teams on /
}

export interface POCAssignment {
  pk: string; // "TEAM#${teamId}"
  sk: string; // "POC#${userId}"
  teamId: string; // Team ID
  userId: string; // Discord user ID of POC
  username?: string; // Cached display username (non-authoritative)
  addedBy: string; // Discord user ID who added this POC (Team Rep)
  addedAt: string; // ISO timestamp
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
  canAcquireTeamRep: boolean;
  canManagePOCs: boolean;
  canTransferTeamRep: boolean;
  assignedTeamPOC: boolean;
  pocs: POCAssignment[];
  pendingTransfer: Pick<PendingTransfer, 'fromUserId' | 'toUserId' | 'token' | 'expiresAt'> | null;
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
    | 'AUTH_LOGOUT';
  actorUserId: string;
  teamId?: string;
  targetUserId?: string;
  details?: Record<string, unknown>;
  timestamp: string;
}
