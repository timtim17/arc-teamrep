import { describe, expect, it, spyOn } from 'bun:test';
import { getConfig } from '../src/lib/config';
import { generateId, generateTeamKey } from '../src/lib/crypto';
import { MockDiscordClient } from '../src/lib/discord';
import { ForbiddenError } from '../src/lib/errors';
import {
  getTeamActor,
  getTeamRoleStatus,
  requireTeamManagerActor,
  requireTeamRepActor,
  syncUserDiscordRoles,
  syncUsersDiscordRoles,
} from '../src/lib/roles';
import { MemoryDataStore } from '../src/lib/store';
import type { Team, UserSession } from '../src/lib/types';

function makeTeam(name = 'Test Team'): Team {
  const id = generateId();
  return {
    pk: `TEAM#${id}`,
    sk: 'METADATA',
    id,
    key: generateTeamKey(),
    name,
    createdAt: new Date().toISOString(),
    discordGuildId: 'guild-1',
    createdBy: 'op-1',
  };
}

function makeSession(userId: string, username: string): UserSession {
  return {
    userId,
    username,
    roles: [],
    isOperator: false,
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
}

describe('Team-scoped DynamoDB membership and Discord projection', () => {
  it('prevents a rep of team A from managing team B even with a Discord Team Rep role', async () => {
    const config = getConfig();
    const store = new MemoryDataStore();
    const teamA = makeTeam('Team A');
    const teamB = makeTeam('Team B');
    await store.createTeam(teamA);
    await store.createTeam(teamB);
    await store.acquireTeamRep({
      teamId: teamA.id,
      userId: 'rep-a',
      username: 'rep_a',
      addedBy: 'rep-a',
    });

    const discord = new MockDiscordClient();
    // Simulate stale/guild-wide Discord roles that must never authorize team-scoped actions.
    discord.seedMember({
      userId: 'rep-a',
      username: 'rep_a',
      roles: [config.discordTeamRepRoleId, config.discordPocRoleId],
    });
    const session = makeSession('rep-a', 'rep_a');

    const actorA = await getTeamActor(teamA, session, discord, store);
    expect(actorA.isTeamRep).toBe(true);

    await expect(requireTeamRepActor(teamB, session, discord, store)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(requireTeamManagerActor(teamB, session, discord, store)).rejects.toThrow(
      ForbiddenError,
    );
  });

  it('allows one user to be Team Rep of two teams simultaneously', async () => {
    const store = new MemoryDataStore();
    const teamA = makeTeam('Team A');
    const teamB = makeTeam('Team B');
    await store.createTeam(teamA);
    await store.createTeam(teamB);

    await store.acquireTeamRep({
      teamId: teamA.id,
      userId: 'multi-rep',
      username: 'multi_rep',
      addedBy: 'multi-rep',
    });
    await store.acquireTeamRep({
      teamId: teamB.id,
      userId: 'multi-rep',
      username: 'multi_rep',
      addedBy: 'multi-rep',
    });

    const reps = await store.listTeamsByRep('multi-rep');
    expect(reps.map((team) => team.id).sort()).toEqual([teamA.id, teamB.id].sort());
    expect((await store.getMembership(teamA.id, 'multi-rep'))?.isTeamRep).toBe(true);
    expect((await store.getMembership(teamB.id, 'multi-rep'))?.isTeamRep).toBe(true);
  });

  it('keeps a Discord role needed by another team when a role is lost on one team', async () => {
    const config = getConfig();
    const store = new MemoryDataStore();
    const teamA = makeTeam('Team A');
    const teamB = makeTeam('Team B');
    await store.createTeam(teamA);
    await store.createTeam(teamB);

    // User is Team Rep of A and only a POC of B.
    await store.acquireTeamRep({
      teamId: teamA.id,
      userId: 'user-1',
      username: 'user_one',
      addedBy: 'user-1',
    });
    await store.addPOCMembership({
      teamId: teamB.id,
      userId: 'user-1',
      username: 'user_one',
      addedBy: 'rep-b',
    });

    const discord = new MockDiscordClient();
    discord.seedMember({ userId: 'user-1', username: 'user_one', roles: [] });
    discord.seedMember({ userId: 'user-2', username: 'user_two', roles: [] });

    const initialSync = await syncUserDiscordRoles(discord, store, 'user-1');
    expect(initialSync.ok).toBe(true);
    expect((await discord.getMemberById('user-1'))?.roles).toEqual(
      expect.arrayContaining([config.discordTeamRepRoleId, config.discordPocRoleId]),
    );

    // Losing Team Rep on A (transferring A) must keep POC because B still needs it.
    await store.transferTeamRep(teamA.id, 'user-1', {
      teamId: teamA.id,
      userId: 'user-2',
      username: 'user_two',
      addedBy: 'user-2',
    });
    const syncResults = await syncUsersDiscordRoles(discord, store, ['user-1', 'user-2']);
    expect(syncResults.every((result) => result.ok)).toBe(true);

    const oldRepRoles = (await discord.getMemberById('user-1'))?.roles ?? [];
    expect(oldRepRoles).not.toContain(config.discordTeamRepRoleId);
    expect(oldRepRoles).toContain(config.discordPocRoleId);

    const newRepRoles = (await discord.getMemberById('user-2'))?.roles ?? [];
    expect(newRepRoles).toContain(config.discordTeamRepRoleId);
    expect(newRepRoles).toContain(config.discordPocRoleId);
  });

  it('keeps Team Rep Discord role when a multi-team rep loses only one team', async () => {
    const config = getConfig();
    const store = new MemoryDataStore();
    const teamA = makeTeam('Team A');
    const teamB = makeTeam('Team B');
    await store.createTeam(teamA);
    await store.createTeam(teamB);
    await store.acquireTeamRep({
      teamId: teamA.id,
      userId: 'multi-rep',
      username: 'multi_rep',
      addedBy: 'multi-rep',
    });
    await store.acquireTeamRep({
      teamId: teamB.id,
      userId: 'multi-rep',
      username: 'multi_rep',
      addedBy: 'multi-rep',
    });

    const discord = new MockDiscordClient();
    discord.seedMember({ userId: 'multi-rep', username: 'multi_rep', roles: [] });
    discord.seedMember({ userId: 'new-rep', username: 'new_rep', roles: [] });

    await syncUserDiscordRoles(discord, store, 'multi-rep');
    await store.transferTeamRep(teamA.id, 'multi-rep', {
      teamId: teamA.id,
      userId: 'new-rep',
      username: 'new_rep',
      addedBy: 'new-rep',
    });
    await syncUsersDiscordRoles(discord, store, ['multi-rep', 'new-rep']);

    expect((await discord.getMemberById('multi-rep'))?.roles).toEqual(
      expect.arrayContaining([config.discordTeamRepRoleId, config.discordPocRoleId]),
    );
  });

  it('keeps DB membership and allows retry when Discord sync fails', async () => {
    const config = getConfig();
    const store = new MemoryDataStore();
    const team = makeTeam('Team A');
    await store.createTeam(team);
    const discord = new MockDiscordClient();
    discord.seedMember({ userId: 'rep-a', username: 'rep_a', roles: [] });

    await store.acquireTeamRep({
      teamId: team.id,
      userId: 'rep-a',
      username: 'rep_a',
      addedBy: 'rep-a',
    });
    spyOn(discord, 'addRole').mockRejectedValueOnce(new Error('Discord API down'));

    const failed = await syncUserDiscordRoles(discord, store, 'rep-a');
    expect(failed.ok).toBe(false);
    expect(failed.retryable).toBe(true);
    expect((await store.getMembership(team.id, 'rep-a'))?.isTeamRep).toBe(true);

    const retried = await syncUserDiscordRoles(discord, store, 'rep-a');
    expect(retried.ok).toBe(true);
    expect((await discord.getMemberById('rep-a'))?.roles).toEqual(
      expect.arrayContaining([config.discordTeamRepRoleId, config.discordPocRoleId]),
    );

    const idempotent = await syncUserDiscordRoles(discord, store, 'rep-a');
    expect(idempotent.ok).toBe(true);
    expect(idempotent.addedRoles).toHaveLength(0);
    expect(idempotent.removedRoles).toHaveLength(0);

  });

  it('never exposes the pending transfer token in team status responses', async () => {
    const store = new MemoryDataStore();
    const team = makeTeam('Team A');
    await store.createTeam(team);
    await store.acquireTeamRep({
      teamId: team.id,
      userId: 'rep-a',
      username: 'rep_a',
      addedBy: 'rep-a',
    });
    await store.savePendingTransfer({
      pk: `TRANSFER#${team.id}`,
      sk: 'PENDING',
      teamId: team.id,
      fromUserId: 'rep-a',
      toUserId: '',
      token: 'secret-transfer-token',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      createdAt: new Date().toISOString(),
    });

    const discord = new MockDiscordClient();
    discord.seedMember({ userId: 'outsider', username: 'outsider', roles: [] });
    const outsiderStatus = await getTeamRoleStatus(
      team,
      makeSession('outsider', 'outsider'),
      discord,
      store,
    );
    expect(outsiderStatus.pendingTransfer).toEqual({
      fromUserId: 'rep-a',
      toUserId: '',
      expiresAt: outsiderStatus.pendingTransfer?.expiresAt ?? 0,
    });
    expect(
      (outsiderStatus.pendingTransfer as unknown as Record<string, unknown>)?.token,
    ).toBeUndefined();

    const repStatus = await getTeamRoleStatus(
      team,
      makeSession('rep-a', 'rep_a'),
      discord,
      store,
    );
    expect(
      (repStatus.pendingTransfer as unknown as Record<string, unknown>)?.token,
    ).toBeUndefined();
  });

  it('forbids a Team Rep from removing their own POC membership while still rep', async () => {
    const store = new MemoryDataStore();
    const team = makeTeam('Team A');
    await store.createTeam(team);
    await store.acquireTeamRep({
      teamId: team.id,
      userId: 'rep-a',
      username: 'rep_a',
      addedBy: 'rep-a',
    });

    await expect(store.removePOCMembership(team.id, 'rep-a')).rejects.toThrow(ForbiddenError);
    expect(await store.getMembership(team.id, 'rep-a')).toMatchObject({
      isTeamRep: true,
      isPOC: true,
    });
  });
});
