import { getConfig, type AppConfig } from './config';
import type { DiscordClient } from './discord';
import { syncUsersDiscordRoles } from './roles';
import type { DataStore } from './store';
import type { DiscordMember, DiscordSyncResult } from './types';

export type RoleName = 'team-rep' | 'poc';

export type RoleDriftIssue = 'missing_role' | 'unexpected_role' | 'missing_member';

export interface RoleDriftItem {
  userId: string;
  username?: string;
  issue: RoleDriftIssue;
  role?: RoleName;
  teamIds?: string[];
}

export interface RoleAuditReport {
  guildMemberCount: number;
  membershipCount: number;
  drift: RoleDriftItem[];
}

export async function auditDiscordRoles(options: {
  store: DataStore;
  discord: DiscordClient;
  config?: AppConfig;
}): Promise<RoleAuditReport> {
  const { store, discord } = options;
  const config = options.config ?? getConfig();
  const [members, memberships] = await Promise.all([
    discord.listMembers(),
    store.listAllMemberships(),
  ]);

  const membersById = new Map<string, DiscordMember>(members.map((m) => [m.userId, m]));
  const repTeamsByUser = new Map<string, string[]>();
  const pocTeamsByUser = new Map<string, string[]>();
  const allTeamsByUser = new Map<string, string[]>();
  const usernameByUser = new Map<string, string>();

  for (const membership of memberships) {
    if (membership.username) usernameByUser.set(membership.userId, membership.username);
    if (membership.isTeamRep) {
      repTeamsByUser.set(membership.userId, [
        ...(repTeamsByUser.get(membership.userId) ?? []),
        membership.teamId,
      ]);
    }
    if (membership.isPOC) {
      pocTeamsByUser.set(membership.userId, [
        ...(pocTeamsByUser.get(membership.userId) ?? []),
        membership.teamId,
      ]);
    }
    allTeamsByUser.set(membership.userId, [
      ...(allTeamsByUser.get(membership.userId) ?? []),
      membership.teamId,
    ]);
  }

  const drift: RoleDriftItem[] = [];
  const checkedUsers = new Set<string>([...membersById.keys(), ...allTeamsByUser.keys()]);

  for (const userId of checkedUsers) {
    const member = membersById.get(userId);
    const username = member?.username ?? usernameByUser.get(userId);
    const expectedRepTeams = repTeamsByUser.get(userId) ?? [];
    const expectedPocTeams = pocTeamsByUser.get(userId) ?? [];

    if (!member) {
      if (expectedRepTeams.length > 0 || expectedPocTeams.length > 0) {
        drift.push({
          userId,
          username,
          issue: 'missing_member',
          teamIds: allTeamsByUser.get(userId) ?? [],
        });
      }
      continue;
    }

    const hasRepRole = member.roles.includes(config.discordTeamRepRoleId);
    const hasPocRole = member.roles.includes(config.discordPocRoleId);

    if (expectedRepTeams.length > 0 && !hasRepRole) {
      drift.push({
        userId,
        username,
        issue: 'missing_role',
        role: 'team-rep',
        teamIds: expectedRepTeams,
      });
    } else if (expectedRepTeams.length === 0 && hasRepRole) {
      drift.push({ userId, username, issue: 'unexpected_role', role: 'team-rep' });
    }

    if (expectedPocTeams.length > 0 && !hasPocRole) {
      drift.push({
        userId,
        username,
        issue: 'missing_role',
        role: 'poc',
        teamIds: expectedPocTeams,
      });
    } else if (expectedPocTeams.length === 0 && hasPocRole) {
      drift.push({ userId, username, issue: 'unexpected_role', role: 'poc' });
    }
  }

  return {
    guildMemberCount: members.length,
    membershipCount: memberships.length,
    drift,
  };
}

export async function fixRoleDrift(options: {
  report: RoleAuditReport;
  store: DataStore;
  discord: DiscordClient;
}): Promise<DiscordSyncResult[]> {
  const { report, store, discord } = options;
  const userIds = Array.from(
    new Set(
      report.drift.filter((item) => item.issue !== 'missing_member').map((item) => item.userId),
    ),
  );
  if (userIds.length === 0) return [];
  return syncUsersDiscordRoles(discord, store, userIds);
}

export function formatRoleAuditReport(report: RoleAuditReport): string {
  const lines = [
    `Discord role audit: ${report.guildMemberCount} guild member(s), ${report.membershipCount} membership(s), ${report.drift.length} drift item(s).`,
  ];
  for (const item of report.drift) {
    const who = item.username ? `${item.username} (${item.userId})` : item.userId;
    if (item.issue === 'missing_member') {
      lines.push(`- ${who}: has DB memberships but is not in the Discord guild`);
    } else if (item.issue === 'missing_role') {
      lines.push(
        `- ${who}: missing ${item.role} role (DB teams: ${item.teamIds?.join(', ') ?? ''})`,
      );
    } else {
      lines.push(`- ${who}: has ${item.role} role in Discord but no matching DB membership`);
    }
  }
  return lines.join('\n');
}

export async function runScheduledRoleAudit(options: {
  store: DataStore;
  discord: DiscordClient;
  config?: AppConfig;
}): Promise<RoleAuditReport> {
  const config = options.config ?? getConfig();
  const report = await auditDiscordRoles({ ...options, config });
  if (report.drift.length === 0) return report;

  if (!config.discordAuditChannelId) {
    console.error('Role audit found drift but DISCORD_AUDIT_CHANNEL_ID is not configured');
    return report;
  }

  const message = formatRoleAuditReport(report).slice(0, 1950);
  await options.discord.sendChannelMessage(config.discordAuditChannelId, message);
  return report;
}
