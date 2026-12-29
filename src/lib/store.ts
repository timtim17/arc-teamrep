import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { getConfig } from './config';
import type { PendingTransfer, POCAssignment, Team } from './types';

export interface DataStore {
  createTeam(team: Team): Promise<Team>;
  listTeams(): Promise<Team[]>;
  listTeamsByRep(userId: string): Promise<Team[]>;
  setTeamRep(teamId: string, userId: string): Promise<void>;
  getTeamByKey(key: string): Promise<Team | null>;
  getTeamById(id: string): Promise<Team | null>;

  addPOCAssignment(assignment: POCAssignment): Promise<POCAssignment>;
  getPOCAssignment(teamId: string, userId: string): Promise<POCAssignment | null>;
  listPOCsByTeam(teamId: string): Promise<POCAssignment[]>;
  listPOCAssignmentsByUser(userId: string): Promise<POCAssignment[]>;
  removePOCAssignment(teamId: string, userId: string): Promise<boolean>;

  savePendingTransfer(transfer: PendingTransfer): Promise<PendingTransfer>;
  getPendingTransfer(teamId: string): Promise<PendingTransfer | null>;
  getPendingTransferByToken(token: string): Promise<PendingTransfer | null>;
  deletePendingTransfer(teamId: string): Promise<void>;
}

export class MemoryDataStore implements DataStore {
  private teamsById = new Map<string, Team>();
  private teamIdByKey = new Map<string, string>();
  private pocsByTeam = new Map<string, Map<string, POCAssignment>>();
  private pendingTransfers = new Map<string, PendingTransfer>();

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
    return Array.from(this.teamsById.values())
      .filter((t) => t.teamRepUserId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async setTeamRep(teamId: string, userId: string): Promise<void> {
    const team = this.teamsById.get(teamId);
    if (team) {
      team.teamRepUserId = userId;
    }
  }

  async getTeamByKey(key: string): Promise<Team | null> {
    const teamId = this.teamIdByKey.get(key);
    if (!teamId) return null;
    return this.teamsById.get(teamId) ?? null;
  }

  async getTeamById(id: string): Promise<Team | null> {
    return this.teamsById.get(id) ?? null;
  }

  async addPOCAssignment(assignment: POCAssignment): Promise<POCAssignment> {
    let teamMap = this.pocsByTeam.get(assignment.teamId);
    if (!teamMap) {
      teamMap = new Map();
      this.pocsByTeam.set(assignment.teamId, teamMap);
    }
    teamMap.set(assignment.userId, assignment);
    return assignment;
  }

  async getPOCAssignment(teamId: string, userId: string): Promise<POCAssignment | null> {
    return this.pocsByTeam.get(teamId)?.get(userId) ?? null;
  }

  async listPOCsByTeam(teamId: string): Promise<POCAssignment[]> {
    const teamMap = this.pocsByTeam.get(teamId);
    if (!teamMap) return [];
    return Array.from(teamMap.values()).sort((a, b) => a.addedAt.localeCompare(b.addedAt));
  }

  async listPOCAssignmentsByUser(userId: string): Promise<POCAssignment[]> {
    const results: POCAssignment[] = [];
    for (const teamMap of this.pocsByTeam.values()) {
      const assignment = teamMap.get(userId);
      if (assignment) results.push(assignment);
    }
    return results;
  }

  async removePOCAssignment(teamId: string, userId: string): Promise<boolean> {
    const teamMap = this.pocsByTeam.get(teamId);
    if (!teamMap) return false;
    return teamMap.delete(userId);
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

export class DynamoDataStore implements DataStore {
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
        IndexName: 'rep-user-index',
        KeyConditionExpression: 'teamRepUserId = :uid',
        ExpressionAttributeValues: { ':uid': userId },
      }),
    );
    const items = (res.Items as Team[] | undefined) ?? [];
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async setTeamRep(teamId: string, userId: string): Promise<void> {
    await this.docClient.send(
      new UpdateCommand({
        TableName: this.teamsTableName,
        Key: { pk: `TEAM#${teamId}`, sk: 'METADATA' },
        UpdateExpression: 'SET teamRepUserId = :uid',
        ExpressionAttributeValues: { ':uid': userId },
      }),
    );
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

  async addPOCAssignment(assignment: POCAssignment): Promise<POCAssignment> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.teamsTableName,
        Item: assignment,
      }),
    );
    return assignment;
  }

  async getPOCAssignment(teamId: string, userId: string): Promise<POCAssignment | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.teamsTableName,
        Key: { pk: `TEAM#${teamId}`, sk: `POC#${userId}` },
      }),
    );
    return (res.Item as POCAssignment | undefined) ?? null;
  }

  async listPOCsByTeam(teamId: string): Promise<POCAssignment[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.teamsTableName,
        KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `TEAM#${teamId}`,
          ':prefix': 'POC#',
        },
      }),
    );
    const items = (res.Items as POCAssignment[] | undefined) ?? [];
    return items.sort((a, b) => a.addedAt.localeCompare(b.addedAt));
  }

  async listPOCAssignmentsByUser(userId: string): Promise<POCAssignment[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.teamsTableName,
        IndexName: 'poc-user-index',
        KeyConditionExpression: 'userId = :uid',
        ExpressionAttributeValues: { ':uid': userId },
      }),
    );
    return (res.Items as POCAssignment[] | undefined) ?? [];
  }

  async removePOCAssignment(teamId: string, userId: string): Promise<boolean> {
    const existing = await this.getPOCAssignment(teamId, userId);
    if (!existing) return false;
    await this.docClient.send(
      new DeleteCommand({
        TableName: this.teamsTableName,
        Key: { pk: `TEAM#${teamId}`, sk: `POC#${userId}` },
      }),
    );
    return true;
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
    teamRepUserId: '100000000000000002',
  });
  void store.addPOCAssignment({
    pk: `TEAM#${demoTeamId}`,
    sk: 'POC#100000000000000003',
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
    typeof existing.listTeamsByRep === 'function' &&
    typeof existing.setTeamRep === 'function' &&
    typeof existing.getPendingTransferByToken === 'function';

  if (!isValid) {
    const config = getConfig();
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
