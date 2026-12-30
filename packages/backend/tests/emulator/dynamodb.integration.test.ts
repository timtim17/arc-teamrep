import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import {
  CreateTableCommand,
  DeleteTableCommand,
  DynamoDBClient,
  waitUntilTableExists,
} from '@aws-sdk/client-dynamodb';
import { app } from '../../src/app';
import { generateId, generateTeamKey } from '../../src/lib/crypto';
import { MockDiscordClient, setDiscordClient } from '../../src/lib/discord';
import { ConflictError } from '../../src/lib/errors';
import { DynamoDataStore, setDataStore } from '../../src/lib/store';
import type { Team } from '../../src/lib/types';

const endpoint = process.env.DYNAMODB_ENDPOINT || process.env.AWS_ENDPOINT_URL;
const region = process.env.AWS_REGION || 'us-east-1';

const runSuffix = Date.now().toString(36);
const teamsTableName = `arc-team-manager-test-${runSuffix}-teams`;
const pendingTransfersTableName = `arc-team-manager-test-${runSuffix}-transfers`;

const OPERATOR_ID = '100000000000000001';
const REP_ID = '100000000000000002';
const POC_ID = '100000000000000003';
const STUDENT_ID = '100000000000000004';

const originalEnv = { ...process.env };

class TestClient {
  private cookies = new Map<string, string>();

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    const cookieHeader = Array.from(this.cookies.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
    if (cookieHeader) headers.set('Cookie', cookieHeader);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const csrf = this.cookies.get('arc_csrf');
      if (csrf) headers.set('X-CSRF-Token', csrf);
    }
    if (init.body != null && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await app.request(path, {
      method,
      headers,
      body: init.body as string | undefined,
    });

    for (const setCookie of res.headers.getSetCookie()) {
      const [pair, ...attributes] = setCookie.split(';');
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired =
        attributes.some((attr) => attr.trim().toLowerCase() === 'max-age=0') || value === '';
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }

  async json<T = Record<string, unknown>>(
    path: string,
    init: RequestInit = {},
  ): Promise<{ res: Response; data: T }> {
    const res = await this.request(path, init);
    const data = (await res.json()) as T;
    return { res, data };
  }

  async login(userId: string): Promise<void> {
    await this.request('/api/auth/session');
    const { res } = await this.json('/api/auth/mock', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
    expect(res.status).toBe(200);
  }
}

const describeIfEmulator = endpoint ? describe : describe.skip;

describeIfEmulator('DynamoDataStore (AWS Emulator / DynamoDB Local)', () => {
  const hasCustomCreds = Boolean(
    process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY,
  );
  const client = new DynamoDBClient({
    region,
    endpoint,
    ...(hasCustomCreds
      ? {
          credentials: {
            accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
          },
        }
      : {}),
  });

  const store = new DynamoDataStore({
    region,
    endpoint,
    teamsTableName,
    pendingTransfersTableName,
  });

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.STAGE;
    process.env.DISCORD_API_MODE = 'mock';
    process.env.DATA_STORE_MODE = 'dynamodb';
    process.env.DYNAMODB_ENDPOINT = endpoint;
    process.env.AWS_REGION = region;
    process.env.TEAMS_TABLE_NAME = teamsTableName;
    process.env.PENDING_TRANSFERS_TABLE_NAME = pendingTransfersTableName;
    process.env.DISCORD_OPERATOR_ROLE_ID = 'role-operator';
    process.env.DISCORD_SERVER_DEV_ROLE_ID = 'role-server-dev';
    process.env.DISCORD_TEAM_REP_ROLE_ID = 'role-team-rep';
    process.env.DISCORD_POC_ROLE_ID = 'role-poc';
    process.env.PUBLIC_APP_URL = 'http://localhost:4321';
    process.env.JWT_SECRET = 'emulator-test-jwt-secret-that-is-long-enough';
    process.env.CSRF_SECRET = 'emulator-test-csrf-secret-that-is-long-enough';

    await client.send(
      new CreateTableCommand({
        TableName: teamsTableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
          { AttributeName: 'key', AttributeType: 'S' },
          { AttributeName: 'userId', AttributeType: 'S' },
          { AttributeName: 'teamId', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
        GlobalSecondaryIndexes: [
          {
            IndexName: 'key-index',
            KeySchema: [{ AttributeName: 'key', KeyType: 'HASH' }],
            Projection: { ProjectionType: 'ALL' },
          },
          {
            IndexName: 'member-user-index',
            KeySchema: [
              { AttributeName: 'userId', KeyType: 'HASH' },
              { AttributeName: 'teamId', KeyType: 'RANGE' },
            ],
            Projection: { ProjectionType: 'ALL' },
          },
        ],
      }),
    );

    await client.send(
      new CreateTableCommand({
        TableName: pendingTransfersTableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
          { AttributeName: 'token', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
        GlobalSecondaryIndexes: [
          {
            IndexName: 'token-index',
            KeySchema: [{ AttributeName: 'token', KeyType: 'HASH' }],
            Projection: { ProjectionType: 'ALL' },
          },
        ],
      }),
    );
    await waitUntilTableExists(
      { client, maxWaitTime: 15, minDelay: 1 },
      { TableName: teamsTableName },
    );
    await waitUntilTableExists(
      { client, maxWaitTime: 15, minDelay: 1 },
      { TableName: pendingTransfersTableName },
    );
  });

  afterAll(async () => {
    await client.send(new DeleteTableCommand({ TableName: teamsTableName })).catch(() => {});
    await client
      .send(new DeleteTableCommand({ TableName: pendingTransfersTableName }))
      .catch(() => {});
    process.env = { ...originalEnv };
  });

  it('creates, fetches by key GSI, and lists teams', async () => {
    const id = generateId();
    const key = generateTeamKey();
    const team: Team = {
      pk: `TEAM#${id}`,
      sk: 'METADATA',
      id,
      key,
      name: 'Emulator Test Team',
      createdAt: new Date().toISOString(),
      discordGuildId: 'guild-emu',
      createdBy: 'op-emu',
    };

    await store.createTeam(team);
    expect(await store.getTeamById(id)).toEqual(team);
    expect(await store.getTeamByKey(key)).toEqual(team);
    const teams = await store.listTeams();
    expect(teams.some((t) => t.id === id)).toBe(true);
  });

  it('persists memberships, queries member-user-index GSI, and enforces conditional acquire/transfer', async () => {
    const id = generateId();
    const team: Team = {
      pk: `TEAM#${id}`,
      sk: 'METADATA',
      id,
      key: generateTeamKey(),
      name: 'Membership Team',
      createdAt: new Date().toISOString(),
      discordGuildId: 'guild-emu',
      createdBy: 'op-emu',
    };
    await store.createTeam(team);
    const teamId = team.id;

    await store.addPOCMembership({
      teamId,
      userId: 'user-123',
      username: 'emu_poc',
      addedBy: 'rep-1',
    });
    expect(await store.getMembership(teamId, 'user-123')).toMatchObject({
      isTeamRep: false,
      isPOC: true,
    });
    expect(await store.listMembershipsByUser('user-123')).toHaveLength(1);
    expect(await store.listMembershipsByTeam(teamId)).toHaveLength(1);
    expect(await store.removePOCMembership(teamId, 'user-123')).toBe(true);
    expect(await store.listMembershipsByUser('user-123')).toHaveLength(0);

    await store.acquireTeamRep({
      teamId,
      userId: 'rep-emu-1',
      username: 'rep_one',
      addedBy: 'rep-emu-1',
    });
    await expect(
      store.acquireTeamRep({
        teamId,
        userId: 'rep-emu-2',
        username: 'rep_two',
        addedBy: 'rep-emu-2',
      }),
    ).rejects.toThrow(ConflictError);
    expect((await store.listTeamsByRep('rep-emu-1')).map((t) => t.id)).toEqual([teamId]);

    await store.transferTeamRep(teamId, 'rep-emu-1', {
      teamId,
      userId: 'rep-emu-2',
      username: 'rep_two',
      addedBy: 'rep-emu-2',
    });
    expect(await store.getMembership(teamId, 'rep-emu-1')).toMatchObject({
      isTeamRep: false,
      isPOC: true,
    });
    expect(await store.getMembership(teamId, 'rep-emu-2')).toMatchObject({
      isTeamRep: true,
      isPOC: true,
    });
  });

  it('saves, reads, and deletes pending transfers', async () => {
    const teamId = generateId();
    await store.savePendingTransfer({
      pk: `TRANSFER#${teamId}`,
      sk: 'PENDING',
      teamId,
      fromUserId: 'rep-1',
      toUserId: 'rep-2',
      token: 'tok-emu-1',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      createdAt: new Date().toISOString(),
    });

    const loaded = await store.getPendingTransfer(teamId);
    expect(loaded?.token).toBe('tok-emu-1');
    await store.deletePendingTransfer(teamId);
    expect(await store.getPendingTransfer(teamId)).toBeNull();
  });

  it('runs the team lifecycle through Hono routes against DynamoDB', async () => {
    setDataStore(store);
    setDiscordClient(new MockDiscordClient());

    const operator = new TestClient();
    await operator.login(OPERATOR_ID);
    const { res: createRes, data: created } = await operator.json<{
      team: { id: string; key: string; name: string };
    }>('/api/teams', {
      method: 'POST',
      body: JSON.stringify({ name: 'Emulator Route Team' }),
    });
    expect(createRes.status).toBe(201);
    const team = created.team;

    const rep = new TestClient();
    await rep.login(REP_ID);
    const { res: acquireRes } = await rep.json(`/api/teams/${team.key}/acquire`, {
      method: 'POST',
    });
    expect(acquireRes.status).toBe(200);

    const student = new TestClient();
    await student.login(STUDENT_ID);
    const { res: conflictRes } = await student.json(`/api/teams/${team.key}/acquire`, {
      method: 'POST',
    });
    expect(conflictRes.status).toBe(409);

    const { res: addPocRes } = await rep.json(`/api/teams/${team.key}/poc`, {
      method: 'POST',
      body: JSON.stringify({ username: 'poc_demo' }),
    });
    expect(addPocRes.status).toBe(201);

    const { res: removePocRes } = await rep.json(`/api/teams/${team.key}/poc/${POC_ID}`, {
      method: 'DELETE',
    });
    expect(removePocRes.status).toBe(200);

    const { res: transferRes, data: transferData } = await rep.json<{
      transfer: { token: string };
    }>(`/api/teams/${team.key}/transfer`, { method: 'POST' });
    expect(transferRes.status).toBe(201);
    const token = transferData.transfer.token;

    const { res: inviteRes } = await student.json(`/api/transfer/${token}`);
    expect(inviteRes.status).toBe(200);

    const { res: confirmRes, data: confirmed } = await student.json<{
      newTeamRepUserId: string;
    }>('/api/transfer/confirm', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
    expect(confirmRes.status).toBe(200);
    expect(confirmed.newTeamRepUserId).toBe(STUDENT_ID);

    const { res: statusRes, data: status } = await student.json<{
      isTeamRep: boolean;
      isPOC: boolean;
      pocs: Array<{ userId: string; isTeamRep: boolean }>;
    }>(`/api/teams/${team.key}/status`);
    expect(statusRes.status).toBe(200);
    expect(status.isTeamRep).toBe(true);
    expect(status.isPOC).toBe(true);
    expect(status.pocs.find((poc) => poc.userId === REP_ID)?.isTeamRep).toBe(false);

    const { res: usedTokenRes } = await student.json(`/api/transfer/${token}`);
    expect(usedTokenRes.status).toBe(404);
  });
});
