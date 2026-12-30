import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { assertProductionConfig, getConfig } from './config';
import { ConflictError, ForbiddenError, NotFoundError } from './errors';
import type { PendingTransfer, Team, TeamMembership, TeamMembershipInput } from './types';

export interface DataStore {
  createTeam(team: Team): Promise<Team>;
  listTeams(): Promise<Team[]>;
  listTeamsByRep(userId: string): Promise<Team[]>;
  getTeamByKey(key: string): Promise<Team | null>;
  getTeamById(id: string): Promise<Team | null>;

  getMembership(teamId: string, userId: string): Promise<TeamMembership | null>;
  listMembershipsByTeam(teamId: string): Promise<TeamMembership[]>;
  listMembershipsByUser(userId: string): Promise<TeamMembership[]>;
  listAllMemberships(): Promise<TeamMembership[]>;
  /** Conditional write: succeeds only if the team currently has no Team Rep. */
  acquireTeamRep(input: TeamMembershipInput): Promise<TeamMembership>;
  /** Conditional write: succeeds only if `fromUserId` is still the current Team Rep. */
  transferTeamRep(teamId: string, fromUserId: string, incoming: TeamMembershipInput): Promise<void>;
  addPOCMembership(input: TeamMembershipInput): Promise<TeamMembership>;
  /** Removes POC membership unless the user is still Team Rep for this team. */
  removePOCMembership(teamId: string, userId: string): Promise<boolean>;

  savePendingTransfer(transfer: PendingTransfer): Promise<PendingTransfer>;
  getPendingTransfer(teamId: string): Promise<PendingTransfer | null>;
  getPendingTransferByToken(token: string): Promise<PendingTransfer | null>;
  deletePendingTransfer(teamId: string): Promise<void>;
}

function membershipKey(teamId: string, userId: string) {
  return { pk: `TEAM#${teamId}`, sk: `MEMBER#${userId}` };
}

function buildMembership(
  input: TeamMembershipInput,
  flags: { isTeamRep: boolean; isPOC: boolean },
  existing: TeamMembership | null,
  now: string,
): TeamMembership {
  return {
    pk: `TEAM#${input.teamId}`,
    sk: `MEMBER#${input.userId}`,
    teamId: input.teamId,
    userId: input.userId,
    username: input.username ?? existing?.username,
    isTeamRep: flags.isTeamRep,
    isPOC: flags.isPOC,
    addedBy: existing?.addedBy ?? input.addedBy,
    addedAt: existing?.addedAt ?? input.addedAt ?? now,
    updatedAt: input.updatedAt ?? now,
  };
}

const DATA_STORE_VERSION = 2;

export class MemoryDataStore implements DataStore {
  readonly version = DATA_STORE_VERSION;
  private teamsById = new Map<string, Team>();
  private teamIdByKey = new Map<string, string>();
  private membershipsByTeam = new Map<string, Map<string, TeamMembership>>();
  private pendingTransfers = new Map<string, PendingTransfer>();

  private getTeamMemberships(teamId: string): Map<string, TeamMembership> {
    let teamMap = this.membershipsByTeam.get(teamId);
    if (!teamMap) {
      teamMap = new Map();
      this.membershipsByTeam.set(teamId, teamMap);
    }
    return teamMap;
  }

  async createTeam(team: Team): Promise<Team> {
    if (this.teamIdByKey.has(team.key)) {
      throw new Error(`Team key already exists: ${team.key}`);
    }
    this.teamsById.set(team.id, team);
    this.teamIdByKey.set(team.key, team.id);
    return team;
  }

  async listTeams(): Promise<Team[]> {
    return Array.from(this.teamsById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  async listTeamsByRep(userId: string): Promise<Team[]> {
    const teams: Team[] = [];
    for (const memberships of this.membershipsByTeam.values()) {
      const membership = memberships.get(userId);
      if (!membership?.isTeamRep) continue;
      const team = this.teamsById.get(membership.teamId);
      if (team) teams.push(team);
    }
    return teams.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getTeamByKey(key: string): Promise<Team | null> {
    const teamId = this.teamIdByKey.get(key);
    if (!teamId) return null;
    return this.teamsById.get(teamId) ?? null;
  }

  async getTeamById(id: string): Promise<Team | null> {
    return this.teamsById.get(id) ?? null;
  }

  async getMembership(teamId: string, userId: string): Promise<TeamMembership | null> {
    return this.membershipsByTeam.get(teamId)?.get(userId) ?? null;
  }

  async listMembershipsByTeam(teamId: string): Promise<TeamMembership[]> {
    const teamMap = this.membershipsByTeam.get(teamId);
    if (!teamMap) return [];
    return Array.from(teamMap.values()).sort((a, b) => a.addedAt.localeCompare(b.addedAt));
  }

  async listMembershipsByUser(userId: string): Promise<TeamMembership[]> {
    const results: TeamMembership[] = [];
    for (const teamMap of this.membershipsByTeam.values()) {
      const membership = teamMap.get(userId);
      if (membership) results.push(membership);
    }
    return results.sort((a, b) => a.teamId.localeCompare(b.teamId));
  }

  async listAllMemberships(): Promise<TeamMembership[]> {
    const all: TeamMembership[] = [];
    for (const teamMap of this.membershipsByTeam.values()) {
      all.push(...teamMap.values());
    }
    return all.sort((a, b) => a.teamId.localeCompare(b.teamId) || a.userId.localeCompare(b.userId));
  }

  async acquireTeamRep(input: TeamMembershipInput): Promise<TeamMembership> {
    const team = this.teamsById.get(input.teamId);
    if (!team) {
      throw new NotFoundError('Team not found');
    }
    const teamMap = this.getTeamMemberships(input.teamId);
    const hasRep =
      Boolean(team.teamRepUserId) ||
      Array.from(teamMap.values()).some((membership) => membership.isTeamRep);
    if (hasRep) {
      throw new ConflictError('Team already has a Team Rep');
    }

    const now = input.updatedAt ?? new Date().toISOString();
    const existing = teamMap.get(input.userId) ?? null;
    const membership = buildMembership(input, { isTeamRep: true, isPOC: true }, existing, now);
    teamMap.set(input.userId, membership);
    team.teamRepUserId = input.userId;
    return membership;
  }

  async transferTeamRep(
    teamId: string,
    fromUserId: string,
    incoming: TeamMembershipInput,
  ): Promise<void> {
    const team = this.teamsById.get(teamId);
    if (!team) {
      throw new NotFoundError('Team not found');
    }
    const teamMap = this.getTeamMemberships(teamId);
    const outgoing = teamMap.get(fromUserId);
    if (team.teamRepUserId !== fromUserId || !outgoing?.isTeamRep) {
      throw new ConflictError('Team Rep changed or transfer conflict; refresh and try again');
    }
    if (incoming.userId === fromUserId) {
      throw new ConflictError('Incoming Team Rep must be a different user');
    }

    const now = incoming.updatedAt ?? new Date().toISOString();
    // The outgoing Team Rep keeps their POC membership for this team.
    teamMap.set(fromUserId, {
      ...outgoing,
      isTeamRep: false,
      isPOC: true,
      updatedAt: now,
    });
    const existingIncoming = teamMap.get(incoming.userId) ?? null;
    const next = buildMembership(
      { ...incoming, teamId },
      { isTeamRep: true, isPOC: true },
      existingIncoming,
      now,
    );
    teamMap.set(incoming.userId, next);
    team.teamRepUserId = incoming.userId;
  }

  async addPOCMembership(input: TeamMembershipInput): Promise<TeamMembership> {
    const teamMap = this.getTeamMemberships(input.teamId);
    const existing = teamMap.get(input.userId) ?? null;
    const now = input.updatedAt ?? new Date().toISOString();
    const membership = buildMembership(
      input,
      { isTeamRep: existing?.isTeamRep ?? false, isPOC: true },
      existing,
      now,
    );
    teamMap.set(input.userId, membership);
    return membership;
  }

  async removePOCMembership(teamId: string, userId: string): Promise<boolean> {
    const teamMap = this.membershipsByTeam.get(teamId);
    const existing = teamMap?.get(userId);
    if (!existing || !existing.isPOC) return false;
    if (existing.isTeamRep) {
      throw new ForbiddenError(
        'Team Reps are also POCs for their team and cannot remove their own POC membership while they remain Team Rep',
      );
    }
    return teamMap!.delete(userId);
  }

  async savePendingTransfer(transfer: PendingTransfer): Promise<PendingTransfer> {
    this.pendingTransfers.set(transfer.teamId, transfer);
    return transfer;
  }

  async getPendingTransfer(teamId: string): Promise<PendingTransfer | null> {
    const transfer = this.pendingTransfers.get(teamId);
    if (!transfer) return null;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (transfer.expiresAt <= nowSeconds) {
      this.pendingTransfers.delete(teamId);
      return null;
    }
    return transfer;
  }

  async getPendingTransferByToken(token: string): Promise<PendingTransfer | null> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    for (const [teamId, transfer] of this.pendingTransfers.entries()) {
      if (transfer.expiresAt <= nowSeconds) {
        this.pendingTransfers.delete(teamId);
        continue;
      }
      if (transfer.token === token) {
        return transfer;
      }
    }
    return null;
  }

  async deletePendingTransfer(teamId: string): Promise<void> {
    this.pendingTransfers.delete(teamId);
  }
}

function isConditionalWriteFailure(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return name === 'ConditionalCheckFailedException' || name === 'TransactionCanceledException';
}

export class DynamoDataStore implements DataStore {
  readonly version = DATA_STORE_VERSION;
  private docClient: DynamoDBDocumentClient;
  private teamsTableName: string;
  private pendingTransfersTableName: string;

  constructor(options?: {
    endpoint?: string;
    region?: string;
    teamsTableName?: string;
    pendingTransfersTableName?: string;
  }) {
    const config = getConfig();
    const client = new DynamoDBClient({
      region: options?.region ?? config.awsRegion,
      endpoint: options?.endpoint ?? config.dynamoDbEndpoint,
    });
    this.docClient = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
    this.teamsTableName = options?.teamsTableName ?? config.teamsTableName;
    this.pendingTransfersTableName =
      options?.pendingTransfersTableName ?? config.pendingTransfersTableName;
  }

  async createTeam(team: Team): Promise<Team> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.teamsTableName,
        Item: team,
        ConditionExpression: 'attribute_not_exists(pk)',
      }),
    );
    return team;
  }

  async listTeams(): Promise<Team[]> {
    const res = await this.docClient.send(
      new ScanCommand({
        TableName: this.teamsTableName,
        FilterExpression: 'sk = :sk',
        ExpressionAttributeValues: { ':sk': 'METADATA' },
      }),
    );
    const items = (res.Items as Team[] | undefined) ?? [];
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listTeamsByRep(userId: string): Promise<Team[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.teamsTableName,
        IndexName: 'member-user-index',
        KeyConditionExpression: 'userId = :uid',
        FilterExpression: 'isTeamRep = :isRep',
        ExpressionAttributeValues: { ':uid': userId, ':isRep': true },
      }),
    );
    const memberships = (res.Items as TeamMembership[] | undefined) ?? [];
    const teams = await Promise.all(
      memberships.map((membership) => this.getTeamById(membership.teamId)),
    );
    return teams
      .filter((team): team is Team => team !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getTeamByKey(key: string): Promise<Team | null> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.teamsTableName,
        IndexName: 'key-index',
        KeyConditionExpression: '#k = :k',
        ExpressionAttributeNames: { '#k': 'key' },
        ExpressionAttributeValues: { ':k': key },
        Limit: 1,
      }),
    );
    return ((res.Items as Team[] | undefined) ?? [])[0] ?? null;
  }

  async getTeamById(id: string): Promise<Team | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.teamsTableName,
        Key: { pk: `TEAM#${id}`, sk: 'METADATA' },
      }),
    );
    return (res.Item as Team | undefined) ?? null;
  }

  async getMembership(teamId: string, userId: string): Promise<TeamMembership | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.teamsTableName,
        Key: membershipKey(teamId, userId),
      }),
    );
    return (res.Item as TeamMembership | undefined) ?? null;
  }

  async listMembershipsByTeam(teamId: string): Promise<TeamMembership[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.teamsTableName,
        KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `TEAM#${teamId}`,
          ':prefix': 'MEMBER#',
        },
      }),
    );
    const items = (res.Items as TeamMembership[] | undefined) ?? [];
    return items.sort((a, b) => a.addedAt.localeCompare(b.addedAt));
  }

  async listMembershipsByUser(userId: string): Promise<TeamMembership[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.teamsTableName,
        IndexName: 'member-user-index',
        KeyConditionExpression: 'userId = :uid',
        ExpressionAttributeValues: { ':uid': userId },
      }),
    );
    const items = (res.Items as TeamMembership[] | undefined) ?? [];
    return items.sort((a, b) => a.teamId.localeCompare(b.teamId));
  }

  async listAllMemberships(): Promise<TeamMembership[]> {
    const items: TeamMembership[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const res = await this.docClient.send(
        new ScanCommand({
          TableName: this.teamsTableName,
          FilterExpression: 'begins_with(sk, :prefix)',
          ExpressionAttributeValues: { ':prefix': 'MEMBER#' },
          ExclusiveStartKey: exclusiveStartKey,
        }),
      );
      items.push(...((res.Items as TeamMembership[] | undefined) ?? []));
      exclusiveStartKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (exclusiveStartKey);
    return items.sort(
      (a, b) => a.teamId.localeCompare(b.teamId) || a.userId.localeCompare(b.userId),
    );
  }

  async acquireTeamRep(input: TeamMembershipInput): Promise<TeamMembership> {
    const now = input.updatedAt ?? new Date().toISOString();
    const username = input.username ?? '';
    const addedAt = input.addedAt ?? now;

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.teamsTableName,
                Key: { pk: `TEAM#${input.teamId}`, sk: 'METADATA' },
                UpdateExpression: 'SET teamRepUserId = :uid',
                ConditionExpression:
                  'attribute_exists(pk) AND (attribute_not_exists(teamRepUserId) OR attribute_type(teamRepUserId, :nullType))',
                ExpressionAttributeValues: {
                  ':uid': input.userId,
                  ':nullType': 'NULL',
                },
              },
            },
            {
              Update: {
                TableName: this.teamsTableName,
                Key: membershipKey(input.teamId, input.userId),
                UpdateExpression:
                  'SET teamId = :teamId, userId = :userId, username = :username, isTeamRep = :true, isPOC = :true, updatedAt = :now, addedBy = if_not_exists(addedBy, :actor), addedAt = if_not_exists(addedAt, :addedAt)',
                ConditionExpression:
                  'attribute_not_exists(pk) OR attribute_not_exists(isTeamRep) OR isTeamRep = :false',
                ExpressionAttributeValues: {
                  ':teamId': input.teamId,
                  ':userId': input.userId,
                  ':username': username,
                  ':true': true,
                  ':false': false,
                  ':now': now,
                  ':actor': input.addedBy,
                  ':addedAt': addedAt,
                },
              },
            },
          ],
        }),
      );
    } catch (err) {
      if (isConditionalWriteFailure(err)) {
        throw new ConflictError('Team already has a Team Rep');
      }
      throw err;
    }

    const membership = await this.getMembership(input.teamId, input.userId);
    if (!membership) {
      throw new Error('Failed to load acquired Team Rep membership');
    }
    return membership;
  }

  async transferTeamRep(
    teamId: string,
    fromUserId: string,
    incoming: TeamMembershipInput,
  ): Promise<void> {
    const now = incoming.updatedAt ?? new Date().toISOString();
    const username = incoming.username ?? '';
    const addedAt = incoming.addedAt ?? now;

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.teamsTableName,
                Key: { pk: `TEAM#${teamId}`, sk: 'METADATA' },
                UpdateExpression: 'SET teamRepUserId = :to',
                ConditionExpression: 'teamRepUserId = :from',
                ExpressionAttributeValues: {
                  ':to': incoming.userId,
                  ':from': fromUserId,
                },
              },
            },
            {
              Update: {
                TableName: this.teamsTableName,
                Key: membershipKey(teamId, fromUserId),
                UpdateExpression: 'SET isTeamRep = :false, isPOC = :true, updatedAt = :now',
                ConditionExpression: 'attribute_exists(pk) AND isTeamRep = :true',
                ExpressionAttributeValues: {
                  ':false': false,
                  ':true': true,
                  ':now': now,
                },
              },
            },
            {
              Update: {
                TableName: this.teamsTableName,
                Key: membershipKey(teamId, incoming.userId),
                UpdateExpression:
                  'SET teamId = :teamId, userId = :userId, username = :username, isTeamRep = :true, isPOC = :true, updatedAt = :now, addedBy = if_not_exists(addedBy, :actor), addedAt = if_not_exists(addedAt, :addedAt)',
                ConditionExpression:
                  'attribute_not_exists(pk) OR attribute_not_exists(isTeamRep) OR isTeamRep = :false',
                ExpressionAttributeValues: {
                  ':teamId': teamId,
                  ':userId': incoming.userId,
                  ':username': username,
                  ':true': true,
                  ':false': false,
                  ':now': now,
                  ':actor': incoming.addedBy,
                  ':addedAt': addedAt,
                },
              },
            },
          ],
        }),
      );
    } catch (err) {
      if (isConditionalWriteFailure(err)) {
        throw new ConflictError('Team Rep changed or transfer conflict; refresh and try again');
      }
      throw err;
    }
  }

  async addPOCMembership(input: TeamMembershipInput): Promise<TeamMembership> {
    const now = input.updatedAt ?? new Date().toISOString();
    const username = input.username ?? '';
    const addedAt = input.addedAt ?? now;

    await this.docClient.send(
      new UpdateCommand({
        TableName: this.teamsTableName,
        Key: membershipKey(input.teamId, input.userId),
        UpdateExpression:
          'SET teamId = :teamId, userId = :userId, username = :username, isPOC = :true, updatedAt = :now, isTeamRep = if_not_exists(isTeamRep, :false), addedBy = if_not_exists(addedBy, :actor), addedAt = if_not_exists(addedAt, :addedAt)',
        ExpressionAttributeValues: {
          ':teamId': input.teamId,
          ':userId': input.userId,
          ':username': username,
          ':true': true,
          ':false': false,
          ':now': now,
          ':actor': input.addedBy,
          ':addedAt': addedAt,
        },
      }),
    );

    const membership = await this.getMembership(input.teamId, input.userId);
    if (!membership) {
      throw new Error('Failed to load POC membership');
    }
    return membership;
  }

  async removePOCMembership(teamId: string, userId: string): Promise<boolean> {
    const existing = await this.getMembership(teamId, userId);
    if (!existing || !existing.isPOC) return false;
    if (existing.isTeamRep) {
      throw new ForbiddenError(
        'Team Reps are also POCs for their team and cannot remove their own POC membership while they remain Team Rep',
      );
    }

    try {
      await this.docClient.send(
        new DeleteCommand({
          TableName: this.teamsTableName,
          Key: membershipKey(teamId, userId),
          ConditionExpression: 'attribute_exists(pk) AND isTeamRep = :false',
          ExpressionAttributeValues: { ':false': false },
        }),
      );
      return true;
    } catch (err) {
      if (isConditionalWriteFailure(err)) {
        throw new ForbiddenError(
          'Team Reps are also POCs for their team and cannot remove their own POC membership while they remain Team Rep',
        );
      }
      throw err;
    }
  }

  async savePendingTransfer(transfer: PendingTransfer): Promise<PendingTransfer> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.pendingTransfersTableName,
        Item: transfer,
      }),
    );
    return transfer;
  }

  async getPendingTransfer(teamId: string): Promise<PendingTransfer | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.pendingTransfersTableName,
        Key: { pk: `TRANSFER#${teamId}`, sk: 'PENDING' },
      }),
    );
    const transfer = (res.Item as PendingTransfer | undefined) ?? null;
    if (!transfer) return null;
    if (transfer.expiresAt <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return transfer;
  }

  async getPendingTransferByToken(token: string): Promise<PendingTransfer | null> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.pendingTransfersTableName,
        IndexName: 'token-index',
        KeyConditionExpression: '#t = :t',
        ExpressionAttributeNames: { '#t': 'token' },
        ExpressionAttributeValues: { ':t': token },
        Limit: 1,
      }),
    );
    const transfer = ((res.Items as PendingTransfer[] | undefined) ?? [])[0] ?? null;
    if (!transfer) return null;
    if (transfer.expiresAt <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return transfer;
  }

  async deletePendingTransfer(teamId: string): Promise<void> {
    await this.docClient.send(
      new DeleteCommand({
        TableName: this.pendingTransfersTableName,
        Key: { pk: `TRANSFER#${teamId}`, sk: 'PENDING' },
      }),
    );
  }
}

function seedDemoData(store: MemoryDataStore, guildId: string): void {
  const demoTeamId = 'demo-team-purdue-arc';
  const now = new Date().toISOString();
  void store.createTeam({
    pk: `TEAM#${demoTeamId}`,
    sk: 'METADATA',
    id: demoTeamId,
    key: 'demo-purdue-arc',
    name: 'Purdue ARC (Demo)',
    createdAt: now,
    discordGuildId: guildId,
    createdBy: '100000000000000001',
  });
  void store.acquireTeamRep({
    teamId: demoTeamId,
    userId: '100000000000000002',
    username: 'team_rep_demo',
    addedBy: '100000000000000002',
    addedAt: now,
  });
  void store.addPOCMembership({
    teamId: demoTeamId,
    userId: '100000000000000003',
    username: 'poc_demo',
    addedBy: '100000000000000002',
    addedAt: now,
  });
}

const globalForStore = globalThis as unknown as { __arcDataStore?: DataStore };

export function getDataStore(): DataStore {
  const existing = globalForStore.__arcDataStore;
  const isValid =
    existing &&
    (existing as DataStore & { version?: number }).version === DATA_STORE_VERSION &&
    typeof existing.listTeamsByRep === 'function' &&
    typeof existing.getMembership === 'function' &&
    typeof existing.acquireTeamRep === 'function' &&
    typeof existing.transferTeamRep === 'function' &&
    typeof existing.getPendingTransferByToken === 'function';

  if (!isValid) {
    const config = getConfig();
    assertProductionConfig(config);
    if (config.dataStoreMode === 'dynamodb') {
      globalForStore.__arcDataStore = new DynamoDataStore();
    } else {
      const memoryStore = new MemoryDataStore();
      if (config.discordApiMode === 'mock' && !config.isProd) {
        seedDemoData(memoryStore, config.discordGuildId);
      }
      globalForStore.__arcDataStore = memoryStore;
    }
  }
  return globalForStore.__arcDataStore!;
}

export function setDataStore(store: DataStore): void {
  globalForStore.__arcDataStore = store;
}
