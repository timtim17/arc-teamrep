import * as fc from 'fast-check';
import { describe, expect, it, spyOn } from 'bun:test';
import { getConfig } from '../src/lib/config';
import { generateId, generateTeamKey } from '../src/lib/crypto';
import { MockDiscordClient } from '../src/lib/discord';
import { ForbiddenError } from '../src/lib/errors';
import {
  assertPOCBelongsToTeam,
  executeAtomicTeamRepTransfer,
  getTeamRoleStatus,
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

describe('Correctness Properties (from design.md)', () => {
  it('Property 1: Unique Team Key Generation (150 iterations)', () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 60 }), () => {
        const key = generateTeamKey();
        expect(seen.has(key)).toBe(false);
        expect(key).toMatch(/^[A-Za-z0-9_-]{22}$/);
        seen.add(key);
      }),
      { numRuns: 150 },
    );
  });

  it('Property 2: Atomic Role Transfer succeeds cleanly and grants POC to incoming rep', async () => {
    const config = getConfig();
    const discord = new MockDiscordClient();
    discord.seedMember({
      userId: 'old-rep',
      username: 'old_rep',
      roles: [config.discordTeamRepRoleId, config.discordPocRoleId],
    });
    discord.seedMember({
      userId: 'new-rep',
      username: 'new_rep',
      roles: [],
    });

    await executeAtomicTeamRepTransfer(discord, 'old-rep', 'new-rep', {
      removePOCFromOutgoing: true,
    });

    const oldMember = await discord.getMemberById('old-rep');
    const newMember = await discord.getMemberById('new-rep');
    expect(oldMember?.roles).not.toContain(config.discordTeamRepRoleId);
    expect(oldMember?.roles).not.toContain(config.discordPocRoleId);
    expect(newMember?.roles).toContain(config.discordTeamRepRoleId);
    expect(newMember?.roles).toContain(config.discordPocRoleId);
  });

  it('Property 2: Atomic Role Transfer keeps POC role on outgoing rep if assigned as POC elsewhere', async () => {
    const config = getConfig();
    const discord = new MockDiscordClient();
    discord.seedMember({
      userId: 'old-rep',
      username: 'old_rep',
      roles: [config.discordTeamRepRoleId, config.discordPocRoleId],
    });
    discord.seedMember({
      userId: 'new-rep',
      username: 'new_rep',
      roles: [],
    });

    await executeAtomicTeamRepTransfer(discord, 'old-rep', 'new-rep', {
      removePOCFromOutgoing: false,
    });

    const oldMember = await discord.getMemberById('old-rep');
    const newMember = await discord.getMemberById('new-rep');
    expect(oldMember?.roles).not.toContain(config.discordTeamRepRoleId);
    expect(oldMember?.roles).toContain(config.discordPocRoleId);
    expect(newMember?.roles).toContain(config.discordTeamRepRoleId);
    expect(newMember?.roles).toContain(config.discordPocRoleId);
  });

  it('Property 2: Atomic Role Transfer rolls back if adding role to new user fails', async () => {
    const config = getConfig();
    const discord = new MockDiscordClient();
    discord.seedMember({
      userId: 'old-rep',
      username: 'old_rep',
      roles: [config.discordTeamRepRoleId],
    });
    discord.seedMember({
      userId: 'new-rep',
      username: 'new_rep',
      roles: [],
    });

    const originalAddRole = discord.addRole.bind(discord);
    spyOn(discord, 'addRole').mockImplementationOnce(async () => {
      throw new Error('Discord API failure on addRole');
    });
    spyOn(discord, 'addRole').mockImplementationOnce(originalAddRole);

    await expect(executeAtomicTeamRepTransfer(discord, 'old-rep', 'new-rep')).rejects.toThrow(
      'Discord API failure on addRole',
    );

    const oldMember = await discord.getMemberById('old-rep');
    const newMember = await discord.getMemberById('new-rep');
    expect(oldMember?.roles).toContain(config.discordTeamRepRoleId);
    expect(newMember?.roles).not.toContain(config.discordTeamRepRoleId);
  });

  it('Property 3: Role Verification Consistency matches Discord roles (60 iterations)', async () => {
    const config = getConfig();
    const rolePool = [
      config.discordOperatorRoleId,
      config.discordTeamRepRoleId,
      config.discordPocRoleId,
      'other-role-1',
    ];

    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.constantFrom(...rolePool)), async (roles) => {
        const store = new MemoryDataStore();
        const discord = new MockDiscordClient();
        const team = makeTeam();
        await store.createTeam(team);

        discord.seedMember({ userId: 'u-1', username: 'user1', roles });
        const session: UserSession = {
          userId: 'u-1',
          username: 'user1',
          roles: [], // intentionally stale to verify Discord is source of truth
          isOperator: false,
          exp: Math.floor(Date.now() / 1000) + 3600,
        };

        const status = await getTeamRoleStatus(team, session, discord, store);
        expect(status.isOperator).toBe(roles.includes(config.discordOperatorRoleId));
        expect(status.isTeamRep).toBe(roles.includes(config.discordTeamRepRoleId));
        expect(status.isPOC).toBe(roles.includes(config.discordPocRoleId));
        expect(status.canAcquireTeamRep).toBe(!roles.includes(config.discordTeamRepRoleId));
      }),
      { numRuns: 60 },
    );
  });

  it('Property 4: POC Assignment Validation prevents cross-team removal', async () => {
    const store = new MemoryDataStore();
    const teamA = makeTeam('Team Alpha');
    const teamB = makeTeam('Team Beta');
    await store.createTeam(teamA);
    await store.createTeam(teamB);

    await store.addPOCAssignment({
      pk: `TEAM#${teamA.id}`,
      sk: 'POC#poc-1',
      teamId: teamA.id,
      userId: 'poc-1',
      addedBy: 'rep-a',
      addedAt: new Date().toISOString(),
    });

    await expect(assertPOCBelongsToTeam(store, teamA.id, 'poc-1')).resolves.toBeUndefined();
    await expect(assertPOCBelongsToTeam(store, teamB.id, 'poc-1')).rejects.toThrow(ForbiddenError);
  });
});
