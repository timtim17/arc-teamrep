import { describe, expect, it } from 'bun:test';
import { generateId, generateTeamKey } from '../src/lib/crypto';
import { ConflictError, ForbiddenError } from '../src/lib/errors';
import { MemoryDataStore } from '../src/lib/store';
import type { Team } from '../src/lib/types';

function makeTeam(name = 'Test Team'): Team {
  const id = generateId();
  const key = generateTeamKey();
  return {
    pk: `TEAM#${id}`,
    sk: 'METADATA',
    id,
    key,
    name,
    createdAt: new Date().toISOString(),
    discordGuildId: 'guild-1',
    createdBy: 'op-1',
  };
}

describe('MemoryDataStore', () => {
  it('creates, looks up by key, and lists teams', async () => {
    const store = new MemoryDataStore();
    const team = makeTeam('MIT Robotics');

    await store.createTeam(team);
    expect(await store.getTeamByKey(team.key)).toEqual(team);
    expect(await store.getTeamById(team.id)).toEqual(team);
    expect(await store.listTeams()).toHaveLength(1);
  });

  it('acquires Team Rep only when the team has no rep and grants POC at the same time', async () => {
    const store = new MemoryDataStore();
    const team = makeTeam();
    await store.createTeam(team);

    const membership = await store.acquireTeamRep({
      teamId: team.id,
      userId: 'rep-1',
      username: 'rep_one',
      addedBy: 'rep-1',
    });
    expect(membership.isTeamRep).toBe(true);
    expect(membership.isPOC).toBe(true);
    expect(await store.listTeamsByRep('rep-1')).toHaveLength(1);
    expect(await store.listTeamsByRep('other-user')).toHaveLength(0);

    await expect(
      store.acquireTeamRep({
        teamId: team.id,
        userId: 'rep-2',
        username: 'rep_two',
        addedBy: 'rep-2',
      }),
    ).rejects.toThrow(ConflictError);
    expect(await store.getMembership(team.id, 'rep-2')).toBeNull();
  });

  it('transfers Team Rep conditionally and keeps the outgoing Team Rep as POC', async () => {
    const store = new MemoryDataStore();
    const team = makeTeam();
    await store.createTeam(team);
    await store.acquireTeamRep({
      teamId: team.id,
      userId: 'rep-1',
      username: 'rep_one',
      addedBy: 'rep-1',
    });

    await expect(
      store.transferTeamRep(team.id, 'wrong-rep', {
        teamId: team.id,
        userId: 'rep-2',
        username: 'rep_two',
        addedBy: 'rep-2',
      }),
    ).rejects.toThrow(ConflictError);

    await store.transferTeamRep(team.id, 'rep-1', {
      teamId: team.id,
      userId: 'rep-2',
      username: 'rep_two',
      addedBy: 'rep-2',
    });
    const outgoing = await store.getMembership(team.id, 'rep-1');
    expect(outgoing).toMatchObject({ isTeamRep: false, isPOC: true });
    const incoming = await store.getMembership(team.id, 'rep-2');
    expect(incoming?.isTeamRep).toBe(true);
    expect(incoming?.isPOC).toBe(true);
    expect(await store.listTeamsByRep('rep-1')).toHaveLength(0);
    expect(await store.listTeamsByRep('rep-2')).toHaveLength(1);
  });

  it('tracks POC memberships across users/teams and enforces the rep-POC invariant', async () => {
    const store = new MemoryDataStore();
    const team = makeTeam();
    const otherTeam = makeTeam('Other Team');
    await store.createTeam(team);
    await store.createTeam(otherTeam);
    await store.acquireTeamRep({
      teamId: team.id,
      userId: 'rep-1',
      username: 'rep_one',
      addedBy: 'rep-1',
    });
    await store.addPOCMembership({
      teamId: otherTeam.id,
      userId: 'u1',
      username: 'poc_user',
      addedBy: 'rep-1',
    });

    expect(await store.getMembership(otherTeam.id, 'u1')).toMatchObject({
      isTeamRep: false,
      isPOC: true,
    });
    expect(await store.listMembershipsByUser('u1')).toHaveLength(1);
    expect(await store.removePOCMembership(otherTeam.id, 'u1')).toBe(true);
    expect(await store.removePOCMembership(otherTeam.id, 'u1')).toBe(false);
    expect(await store.listMembershipsByUser('u1')).toHaveLength(0);

    await expect(store.removePOCMembership(team.id, 'rep-1')).rejects.toThrow(ForbiddenError);
    expect((await store.getMembership(team.id, 'rep-1'))?.isPOC).toBe(true);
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
