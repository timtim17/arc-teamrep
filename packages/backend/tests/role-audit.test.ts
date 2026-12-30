import { describe, expect, it } from 'bun:test';
import { getConfig } from '../src/lib/config';
import { MockDiscordClient } from '../src/lib/discord';
import { auditDiscordRoles, fixRoleDrift, runScheduledRoleAudit } from '../src/lib/role-audit';
import { MemoryDataStore } from '../src/lib/store';

const STUDENT_ID = '100000000000000004';
const POC_ID = '100000000000000003';
const REP_ID = '100000000000000002';

async function setupStoreWithTeam() {
  const store = new MemoryDataStore();
  const now = new Date().toISOString();
  await store.createTeam({
    pk: 'TEAM#team-1',
    sk: 'METADATA',
    id: 'team-1',
    key: 'team-1',
    name: 'Audit Team',
    createdAt: now,
    discordGuildId: 'mock-guild-id',
    createdBy: 'test',
  });
  return store;
}

describe('Role drift audit', () => {
  it('reports missing and unexpected roles and can fix them', async () => {
    const store = await setupStoreWithTeam();
    const discord = new MockDiscordClient();
    await store.addPOCMembership({
      teamId: 'team-1',
      userId: STUDENT_ID,
      username: 'student_member',
      addedBy: 'test',
    });
    await store.acquireTeamRep({
      teamId: 'team-1',
      userId: REP_ID,
      username: 'team_rep_demo',
      addedBy: 'test',
    });

    const config = getConfig();
    const report = await auditDiscordRoles({ store, discord, config });
    const issues = report.drift.map((item) => `${item.userId}:${item.issue}:${item.role ?? ''}`);
    expect(issues).toContain(`${STUDENT_ID}:missing_role:poc`);
    expect(issues).toContain(`${REP_ID}:missing_role:poc`);
    expect(issues).toContain(`${POC_ID}:unexpected_role:poc`);

    const results = await fixRoleDrift({ report, store, discord });
    expect(results.every((result) => result.ok)).toBe(true);

    const after = await auditDiscordRoles({ store, discord, config });
    expect(after.drift).toEqual([]);
  });

  it('posts a summary to the configured Discord channel when drift is found', async () => {
    const store = await setupStoreWithTeam();
    const discord = new MockDiscordClient();
    await store.addPOCMembership({
      teamId: 'team-1',
      userId: STUDENT_ID,
      username: 'student_member',
      addedBy: 'test',
    });
    const config = { ...getConfig(), discordAuditChannelId: 'channel-123' };

    const report = await runScheduledRoleAudit({ store, discord, config });
    expect(report.drift.length).toBeGreaterThan(0);
    expect(discord.messages).toHaveLength(1);
    expect(discord.messages[0]?.channelId).toBe('channel-123');
    expect(discord.messages[0]?.content).toContain('student_member');
  });
});
