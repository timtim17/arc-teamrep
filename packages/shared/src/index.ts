import { z } from 'zod';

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

export type TeamSummary = Pick<Team, 'id' | 'key' | 'name' | 'createdAt'>;

export interface SessionUser extends UserSession {
  isTeamRep: boolean;
  isPOC: boolean;
  repTeamIds: string[];
  pocTeamIds: string[];
  repTeams: TeamSummary[];
}

export interface SessionResponse {
  authenticated: boolean;
  user: SessionUser | null;
  csrfToken: string;
  discordApiMode: 'mock' | 'live';
}

export interface HealthResponse {
  status: 'ok';
  dataStoreMode: 'memory' | 'dynamodb';
  discordApiMode: 'mock' | 'live';
  timestamp: string;
}

export interface TransferInitiation {
  teamId: string;
  fromUserId: string;
  token: string;
  expiresAt: number;
  transferPath: string;
  transferUrl: string;
}

export interface TransferInviteInfo {
  team: Pick<Team, 'key' | 'name'>;
  expiresAt: number;
  fromUserId: string;
}

// ── Request schemas ──────────────────────────────────────────────────────────

export const mockLoginRequestSchema = z.object({
  userId: z.string().min(1),
});

export const createTeamRequestSchema = z.object({
  name: z.string().trim().min(2, 'Team name must be at least 2 characters').max(80),
});

export const addPocRequestSchema = z.object({
  username: z.string().trim().min(1, 'Discord username is required').max(64),
  confirmUserId: z.string().min(1).optional(),
});

export const confirmTransferRequestSchema = z.object({
  token: z.string().min(1, 'Transfer token is required'),
});

export const syncRolesRequestSchema = z.object({
  userId: z.string().min(1).optional(),
});

// ── Response schemas ─────────────────────────────────────────────────────────

export const apiErrorSchema = z.object({
  error: z.string(),
  code: z.string(),
});

export const pocCandidateSchema = z.object({
  userId: z.string(),
  username: z.string(),
  globalName: z.string().nullable().optional(),
  avatar: z.string().nullable().optional(),
});

export type PocCandidate = z.infer<typeof pocCandidateSchema>;

export const pocConfirmationRequiredSchema = z.object({
  error: z.string(),
  code: z.literal('USERNAME_CONFIRMATION_REQUIRED'),
  candidates: z.array(pocCandidateSchema),
});

export const teamSchema = z.object({
  pk: z.string(),
  sk: z.literal('METADATA'),
  id: z.string(),
  key: z.string(),
  name: z.string(),
  createdAt: z.string(),
  discordGuildId: z.string(),
  createdBy: z.string(),
  teamRepUserId: z.string().nullable().optional(),
});

export const teamSummarySchema = teamSchema.pick({
  id: true,
  key: true,
  name: true,
  createdAt: true,
});

export const teamMembershipSchema = z.object({
  pk: z.string(),
  sk: z.string(),
  teamId: z.string(),
  userId: z.string(),
  username: z.string().optional(),
  isTeamRep: z.boolean(),
  isPOC: z.boolean(),
  addedBy: z.string(),
  addedAt: z.string(),
  updatedAt: z.string(),
});

export const pendingTransferSchema = z.object({
  pk: z.string(),
  sk: z.literal('PENDING'),
  teamId: z.string(),
  fromUserId: z.string(),
  toUserId: z.string(),
  token: z.string(),
  expiresAt: z.number(),
  createdAt: z.string(),
});

export const discordSyncResultSchema = z.object({
  userId: z.string(),
  ok: z.boolean(),
  addedRoles: z.array(z.string()),
  removedRoles: z.array(z.string()),
  error: z.string().optional(),
  retryable: z.boolean().optional(),
});

export const teamRoleStatusSchema = z.object({
  team: teamSummarySchema,
  authenticated: z.boolean(),
  isOperator: z.boolean(),
  isServerDev: z.boolean().optional(),
  isTeamRep: z.boolean(),
  isPOC: z.boolean(),
  hasTeamRep: z.boolean(),
  canAcquireTeamRep: z.boolean(),
  canManagePOCs: z.boolean(),
  canTransferTeamRep: z.boolean(),
  assignedTeamPOC: z.boolean(),
  pocs: z.array(teamMembershipSchema),
  pendingTransfer: z
    .object({
      fromUserId: z.string(),
      toUserId: z.string(),
      expiresAt: z.number(),
    })
    .nullable(),
});

export const sessionUserSchema = z.object({
  userId: z.string(),
  username: z.string(),
  avatar: z.string().nullable().optional(),
  roles: z.array(z.string()),
  isOperator: z.boolean(),
  isServerDev: z.boolean().optional(),
  exp: z.number(),
  isTeamRep: z.boolean(),
  isPOC: z.boolean(),
  repTeamIds: z.array(z.string()),
  pocTeamIds: z.array(z.string()),
  repTeams: z.array(teamSummarySchema),
});

export const sessionResponseSchema = z.object({
  authenticated: z.boolean(),
  user: sessionUserSchema.nullable(),
  csrfToken: z.string(),
  discordApiMode: z.enum(['mock', 'live']),
});

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  dataStoreMode: z.enum(['memory', 'dynamodb']),
  discordApiMode: z.enum(['mock', 'live']),
  timestamp: z.string(),
});

export const teamListResponseSchema = z.object({
  teams: z.array(
    teamSchema.extend({
      url: z.string(),
      path: z.string(),
      pocCount: z.number(),
    }),
  ),
});

export const createTeamResponseSchema = z.object({
  team: teamSchema.extend({
    url: z.string(),
    path: z.string(),
  }),
});

export const transferInitiationResponseSchema = z.object({
  transfer: z.object({
    teamId: z.string(),
    fromUserId: z.string(),
    token: z.string(),
    expiresAt: z.number(),
    transferPath: z.string(),
    transferUrl: z.string(),
  }),
});

export const transferInviteResponseSchema = z.object({
  team: teamSummarySchema.pick({ key: true, name: true }),
  expiresAt: z.number(),
  fromUserId: z.string(),
});

export const activeTransferResponseSchema = z.object({
  transfer: z
    .object({
      teamId: z.string(),
      fromUserId: z.string(),
      token: z.string(),
      expiresAt: z.number(),
      transferPath: z.string(),
      transferUrl: z.string(),
    })
    .nullable(),
});
