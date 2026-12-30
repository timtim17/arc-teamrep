import { describe, expect, it, spyOn } from 'bun:test';
import { parseSeedCsv, runSeed } from '../scripts/seed';
import { getConfig } from '../src/lib/config';
import { MockDiscordClient } from '../src/lib/discord';
import { MemoryDataStore } from '../src/lib/store';

const sampleCsv = `Team Name,Team Code,Team Rep,POC 1,POCs
"Robotics, Team A",alpha,team_rep_demo,poc_demo,"poc_demo; student_member"
"Team B",beta,@student_member,missing_user,
`;

describe('Seed script', () => {
  it('parses flexible Google Sheet CSV headers and quoted fields', () => {
    const rows = parseSeedCsv(sampleCsv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      rowNumber: 2,
      teamName: 'Robotics, Team A',
      teamKey: 'alpha',
      repUsernames: ['team_rep_demo'],
      pocUsernames: ['poc_demo', 'student_member'],
    });
    expect(rows[1].repUsernames).toEqual(['student_member']);
    expect(rows[1].pocUsernames).toEqual(['missing_user']);
  });

  it('defaults to dry-run and does not write memberships', async () => {
    const store = new MemoryDataStore();
    const discord = new MockDiscordClient();
    const report = await runSeed({
      csvText: sampleCsv,
      store,
      discord,
      apply: false,
    });

    expect(report.dryRun).toBe(true);
    expect(await store.listTeams()).toHaveLength(0);
    expect(report.plannedActions.some((action) => action.includes('create team'))).toBe(true);
    expect(report.unmatchedUsernames).toEqual([
      {
        rowNumber: 3,
        teamName: 'Team B',
        role: 'poc',
        username: 'missing_user',
      },
    ]);
  });

  it('flags usernames that only fuzzy-match a guild member', async () => {
    const store = new MemoryDataStore();
    const discord = new MockDiscordClient();
    spyOn(discord, 'findMemberByUsername').mockResolvedValue({
      userId: 'fuzzy',
      username: 'different_person',
      roles: [],
    });

    const report = await runSeed({
      csvText: 'Team,Team Rep\nTeam F,someone\n',
      store,
      discord,
      apply: false,
    });
    expect(report.unmatchedUsernames).toHaveLength(1);
    expect(report.unmatchedUsernames[0]?.username).toBe('someone');
  });

  it('applies teams, reps, and POCs and syncs Discord roles when --apply is set', async () => {
    const config = getConfig();
    const store = new MemoryDataStore();
    const discord = new MockDiscordClient();
    discord.seedMember({ userId: 'member-1', username: 'student_member_x', roles: [] });
    const csv = `Team,Team Rep,POC
Seed Team,team_rep_demo,student_member_x
`;

    const report = await runSeed({ csvText: csv, store, discord, apply: true });
    expect(report.dryRun).toBe(false);
    expect(report.unmatchedUsernames).toHaveLength(0);
    expect(report.syncResults.every((result) => result.ok)).toBe(true);

    const teams = await store.listTeams();
    expect(teams).toHaveLength(1);
    const team = teams[0]!;
    const rep = await store.getMembership(team.id, '100000000000000002');
    expect(rep?.isTeamRep).toBe(true);
    expect(rep?.isPOC).toBe(true);
    const poc = await store.getMembership(team.id, 'member-1');
    expect(poc?.isPOC).toBe(true);

    expect((await discord.getMemberById('100000000000000002'))?.roles).toEqual(
      expect.arrayContaining([config.discordTeamRepRoleId, config.discordPocRoleId]),
    );
    expect((await discord.getMemberById('member-1'))?.roles).toContain(
      config.discordPocRoleId,
    );
  });
});
