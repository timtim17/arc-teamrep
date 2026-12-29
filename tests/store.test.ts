import { describe, expect, it } from 'bun:test';
import { generateId, generateTeamKey } from '../src/lib/crypto';
import { MemoryDataStore } from '../src/lib/store';
import type { Team } from '../src/lib/types';

describe('MemoryDataStore', () => {
  it('creates, looks up by key, and lists teams', async () => {
    const store = new MemoryDataStore();
    const id = generateId();
    const key = generateTeamKey();
    const team: Team = {
      pk: `TEAM#${id}`,
      sk: 'METADATA',
      id,
      key,
      name: 'MIT Robotics',
      createdAt: new Date().toISOString(),
      discordGuildId: 'guild-1',
      createdBy: 'op-1',
    };

    await store.createTeam(team);
    expect(await store.getTeamByKey(key)).toEqual(team);
    expect(await store.getTeamById(id)).toEqual(team);
    expect(await store.listTeams()).toHaveLength(1);

    await store.setTeamRep(id, 'rep-1');
    expect(await store.listTeamsByRep('rep-1')).toHaveLength(1);
    expect(await store.listTeamsByRep('other-user')).toHaveLength(0);
  });

  it('tracks and cleans up POC assignments across users and teams', async () => {
    const store = new MemoryDataStore();
    await store.addPOCAssignment({
      pk: 'TEAM#t1',
      sk: 'POC#u1',
      teamId: 't1',
      userId: 'u1',
      addedBy: 'rep-1',
      addedAt: new Date().toISOString(),
    });

    expect(await store.listPOCsByTeam('t1')).toHaveLength(1);
    expect(await store.listPOCAssignmentsByUser('u1')).toHaveLength(1);
    expect(await store.removePOCAssignment('t1', 'u1')).toBe(true);
    expect(await store.listPOCsByTeam('t1')).toHaveLength(0);
    expect(await store.listPOCAssignmentsByUser('u1')).toHaveLength(0);
  });

  it('looks up active pending transfers by token and expires past TTL', async () => {
    const store = new MemoryDataStore();
    await store.savePendingTransfer({
      pk: 'TRANSFER#t1',
      sk: 'PENDING',
      teamId: 't1',
      fromUserId: 'rep-1',
      toUserId: '',
      token: 'tok-active',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      createdAt: new Date().toISOString(),
    });
    expect((await store.getPendingTransferByToken('tok-active'))?.teamId).toBe('t1');
    expect(await store.getPendingTransferByToken('tok-missing')).toBeNull();

    await store.savePendingTransfer({
      pk: 'TRANSFER#t2',
      sk: 'PENDING',
      teamId: 't2',
      fromUserId: 'rep-2',
      toUserId: '',
      token: 'tok-expired',
      expiresAt: Math.floor(Date.now() / 1000) - 10,
      createdAt: new Date().toISOString(),
    });

    expect(await store.getPendingTransfer('t2')).toBeNull();
    expect(await store.getPendingTransferByToken('tok-expired')).toBeNull();
  });
});
