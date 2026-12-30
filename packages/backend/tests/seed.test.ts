import { describe, expect, it, spyOn } from 'bun:test';
import { SEED_CSV_HEADER, parseSeedCsv, runSeed } from '../scripts/seed';
import { getConfig } from '../src/lib/config';
import { MockDiscordClient } from '../src/lib/discord';
import { MemoryDataStore } from '../src/lib/store';

const sampleCsv = `team_name,team_key,rep_usernames,poc_usernames
"Robotics, Team A",alpha,team_rep_demo,"poc_demo; student_member"
Team B,beta,@student_member,missing_user
`;

describe('Seed script', () => {
  it('parses the canonical CSV template and quoted fields', () => {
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

  it('rejects unknown or missing columns instead of guessing headers', () => {
    expect(() => parseSeedCsv('Team Name,Team Rep\nTeam A,someone\n')).toThrow(
      /unsupported column\(s\)/,
    );
    expect(() => parseSeedCsv('team_name,rep_usernames\nTeam A,someone\n')).toThrow(
      /missing required column\(s\): poc_usernames/,
    );
    expect(SEED_CSV_HEADER).toBe('team_name,team_key,rep_usernames,poc_usernames');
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
    spyOn(discord, 'searchMembers').mockResolvedValue([
      {
        userId: 'fuzzy',
        username: 'different_person',
        roles: [],
      },
    ]);

    const report = await runSeed({
      csvText: 'team_name,rep_usernames,poc_usernames\nTeam F,someone,\n',
      store,
      discord,
      apply: false,
    });
    expect(report.unmatchedUsernames).toHaveLength(1);
    expect(report.unmatchedUsernames[0]?.username).toBe('someone');
  });

  it('writes memberships without touching Discord roles by default when --apply is set', async () => {
    const config = getConfig();
    const store = new MemoryDataStore();
    const discord = new MockDiscordClient();
    discord.seedMember({ userId: 'member-1', username: 'student_member_x', roles: [] });
    const csv = `team_name,team_key,rep_usernames,poc_usernames
Seed Team,seed,team_rep_demo,student_member_x
`;

    const report = await runSeed({ csvText: csv, store, discord, apply: true });
    expect(report.dryRun).toBe(false);
    expect(report.unmatchedUsernames).toHaveLength(0);
    expect(report.syncResults).toHaveLength(0);

    const teams = await store.listTeams();
    expect(teams).toHaveLength(1);
    const team = teams[0]!;
    const rep = await store.getMembership(team.id, '100000000000000002');
    expect(rep?.isTeamRep).toBe(true);
    expect(rep?.isPOC).toBe(true);
    const poc = await store.getMembership(team.id, 'member-1');
    expect(poc?.isPOC).toBe(true);

    expect(await discord.getMemberById('member-1')).toMatchObject({ roles: [] });
    expect((await discord.getMemberById('100000000000000002'))?.roles).not.toContain(
      config.discordPocRoleId,
    );
  });

  it('syncs Discord roles only when --sync is explicitly passed', async () => {
    const config = getConfig();
    const store = new MemoryDataStore();
    const discord = new MockDiscordClient();
    discord.seedMember({ userId: 'member-1', username: 'student_member_x', roles: [] });
    const csv = `team_name,team_key,rep_usernames,poc_usernames
Seed Team,seed,team_rep_demo,student_member_x
`;

    const report = await runSeed({ csvText: csv, store, discord, apply: true, sync: true });
    expect(report.syncResults.every((result) => result.ok)).toBe(true);

    const teams = await store.listTeams();
    const team = teams[0]!;
    const rep = await store.getMembership(team.id, '100000000000000002');
    expect(rep?.isTeamRep).toBe(true);
    expect(rep?.isPOC).toBe(true);
    const poc = await store.getMembership(team.id, 'member-1');
    expect(poc?.isPOC).toBe(true);

    expect((await discord.getMemberById('100000000000000002'))?.roles).toEqual(
      expect.arrayContaining([config.discordTeamRepRoleId, config.discordPocRoleId]),
    );
    expect((await discord.getMemberById('member-1'))?.roles).toContain(config.discordPocRoleId);
  });
});
