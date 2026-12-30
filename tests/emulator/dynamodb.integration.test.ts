import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import {
  CreateTableCommand,
  DeleteTableCommand,
  DynamoDBClient,
  waitUntilTableExists,
} from '@aws-sdk/client-dynamodb';
import { generateId, generateTeamKey } from '../../src/lib/crypto';
import { ConflictError } from '../../src/lib/errors';
import { DynamoDataStore } from '../../src/lib/store';
import type { Team } from '../../src/lib/types';

const endpoint = process.env.DYNAMODB_ENDPOINT || process.env.AWS_ENDPOINT_URL;
const region = process.env.AWS_REGION || 'us-east-1';

const runSuffix = Date.now().toString(36);
const teamsTableName = `arc-team-manager-test-${runSuffix}-teams`;
const pendingTransfersTableName = `arc-team-manager-test-${runSuffix}-transfers`;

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
});
