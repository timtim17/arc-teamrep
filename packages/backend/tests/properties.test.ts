import * as fc from 'fast-check';
import { describe, expect, it } from 'bun:test';
import { getConfig } from '../src/lib/config';
import { generateId, generateTeamKey } from '../src/lib/crypto';
import { MockDiscordClient } from '../src/lib/discord';
import { ForbiddenError } from '../src/lib/errors';
import {
  assertPOCBelongsToTeam,
  getTeamRoleStatus,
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

  it('Property 2: Conditional Role Transfer updates membership and projects Discord roles', async () => {
    const config = getConfig();
    const store = new MemoryDataStore();
    const discord = new MockDiscordClient();
    const team = makeTeam();
    await store.createTeam(team);
    discord.seedMember({
      userId: 'old-rep',
      username: 'old_rep',
      roles: [config.discordTeamRepRoleId, config.discordPocRoleId],
    });
    discord.seedMember({ userId: 'new-rep', username: 'new_rep', roles: [] });

    await store.acquireTeamRep({
      teamId: team.id,
      userId: 'old-rep',
      username: 'old_rep',
      addedBy: 'old-rep',
    });
    await store.transferTeamRep(team.id, 'old-rep', {
      teamId: team.id,
      userId: 'new-rep',
      username: 'new_rep',
      addedBy: 'new-rep',
    });
    await syncUsersDiscordRoles(discord, store, ['old-rep', 'new-rep']);

    const oldMember = await discord.getMemberById('old-rep');
    const newMember = await discord.getMemberById('new-rep');
    expect(oldMember?.roles).not.toContain(config.discordTeamRepRoleId);
    expect(oldMember?.roles).toContain(config.discordPocRoleId);
    expect(newMember?.roles).toContain(config.discordTeamRepRoleId);
    expect(newMember?.roles).toContain(config.discordPocRoleId);
    expect((await store.getTeamById(team.id))?.teamRepUserId).toBe('new-rep');
  });

  it('Property 2: Conditional Role Transfer keeps POC membership on the outgoing rep', async () => {
    const config = getConfig();
    const store = new MemoryDataStore();
    const discord = new MockDiscordClient();
    const teamA = makeTeam('Team A');
    const teamB = makeTeam('Team B');
    await store.createTeam(teamA);
    await store.createTeam(teamB);
    discord.seedMember({
      userId: 'old-rep',
      username: 'old_rep',
      roles: [config.discordTeamRepRoleId, config.discordPocRoleId],
    });
    discord.seedMember({ userId: 'new-rep', username: 'new_rep', roles: [] });

    await store.acquireTeamRep({
      teamId: teamA.id,
      userId: 'old-rep',
      username: 'old_rep',
      addedBy: 'old-rep',
    });
    await store.addPOCMembership({
      teamId: teamB.id,
      userId: 'old-rep',
      username: 'old_rep',
      addedBy: 'rep-b',
    });
    await store.transferTeamRep(teamA.id, 'old-rep', {
      teamId: teamA.id,
      userId: 'new-rep',
      username: 'new_rep',
      addedBy: 'new-rep',
    });
    await syncUsersDiscordRoles(discord, store, ['old-rep', 'new-rep']);

    const oldMember = await discord.getMemberById('old-rep');
    const newMember = await discord.getMemberById('new-rep');
    expect(oldMember?.roles).not.toContain(config.discordTeamRepRoleId);
    expect(oldMember?.roles).toContain(config.discordPocRoleId);
    expect(newMember?.roles).toContain(config.discordTeamRepRoleId);
    expect(newMember?.roles).toContain(config.discordPocRoleId);
  });

  it('Property 3: Role Verification Consistency uses DynamoDB membership (60 iterations)', async () => {
    const config = getConfig();
    const rolePool = [
      config.discordOperatorRoleId,
      config.discordServerDevRoleId,
      config.discordTeamRepRoleId,
      config.discordPocRoleId,
      'other-role-1',
    ];

    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.constantFrom(...rolePool)),
        fc.boolean(),
        fc.boolean(),
        async (roles, isTeamRep, isPOC) => {
          const store = new MemoryDataStore();
          const discord = new MockDiscordClient();
          const team = makeTeam();
          await store.createTeam(team);

          if (isTeamRep) {
            await store.acquireTeamRep({
              teamId: team.id,
              userId: 'u-1',
              username: 'user1',
              addedBy: 'u-1',
            });
          } else if (isPOC) {
            await store.addPOCMembership({
              teamId: team.id,
              userId: 'u-1',
              username: 'user1',
              addedBy: 'rep-1',
            });
          }

          discord.seedMember({ userId: 'u-1', username: 'user1', roles });
          const session: UserSession = {
            userId: 'u-1',
            username: 'user1',
            roles: [], // intentionally stale; authorization must use DB + live Discord admin roles
            isOperator: false,
            exp: Math.floor(Date.now() / 1000) + 3600,
          };

          const status = await getTeamRoleStatus(team, session, discord, store);
          expect(status.isOperator).toBe(roles.includes(config.discordOperatorRoleId));
          expect(status.isServerDev).toBe(roles.includes(config.discordServerDevRoleId));
          // Discord Team Rep/POC roles alone must never grant team-scoped status.
          expect(status.isTeamRep).toBe(isTeamRep);
          expect(status.isPOC).toBe(isTeamRep || isPOC);
          expect(status.hasTeamRep).toBe(isTeamRep);
          expect(status.canAcquireTeamRep).toBe(!isTeamRep);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('Property 4: POC Assignment Validation prevents cross-team removal', async () => {
    const store = new MemoryDataStore();
    const teamA = makeTeam('Team Alpha');
    const teamB = makeTeam('Team Beta');
    await store.createTeam(teamA);
    await store.createTeam(teamB);

    await store.addPOCMembership({
      teamId: teamA.id,
      userId: 'poc-1',
      username: 'poc_one',
      addedBy: 'rep-a',
    });

    await expect(assertPOCBelongsToTeam(store, teamA.id, 'poc-1')).resolves.toBeUndefined();
    await expect(assertPOCBelongsToTeam(store, teamB.id, 'poc-1')).rejects.toThrow(ForbiddenError);
  });
});
