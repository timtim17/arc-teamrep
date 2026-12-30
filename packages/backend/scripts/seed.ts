import { readFileSync } from 'node:fs';
import { getConfig } from '../src/lib/config';
import { generateId, generateTeamKey } from '../src/lib/crypto';
import { getDiscordClient, type DiscordClient } from '../src/lib/discord';
import { syncUsersDiscordRoles } from '../src/lib/roles';
import { getDataStore, type DataStore } from '../src/lib/store';
import type { DiscordMember, DiscordSyncResult, Team } from '../src/lib/types';

export interface ParsedSeedRow {
  rowNumber: number;
  teamName: string;
  teamKey?: string;
  repUsernames: string[];
  pocUsernames: string[];
}

export interface UnmatchedUsername {
  rowNumber: number;
  teamName: string;
  role: 'rep' | 'poc';
  username: string;
}

export interface SeedConflict {
  rowNumber: number;
  teamName: string;
  message: string;
}

export interface SeedReport {
  dryRun: boolean;
  plannedActions: string[];
  unmatchedUsernames: UnmatchedUsername[];
  conflicts: SeedConflict[];
  syncResults: DiscordSyncResult[];
}

export interface RunSeedOptions {
  csvText: string;
  store: DataStore;
  discord: DiscordClient;
  apply: boolean;
  log?: (line: string) => void;
}

/** Minimal RFC-4180-style CSV parser supporting quoted fields and embedded newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim().length > 0));
}

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').trim();
}

function parseUsernameCell(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map(normalizeUsername)
    .filter((value) => value.length > 0);
}

export function parseSeedCsv(csvText: string): ParsedSeedRow[] {
  const rows = parseCsv(csvText);
  if (rows.length === 0) {
    throw new Error('CSV is empty');
  }

  const headers = rows[0].map(normalizeHeader);
  const teamNameIndex = headers.findIndex(
    (header) =>
      header === 'team' ||
      header === 'name' ||
      header === 'school' ||
      header === 'team_name' ||
      header === 'teamname' ||
      header === 'organization',
  );
  const teamKeyIndex = headers.findIndex(
    (header) =>
      header === 'key' ||
      header === 'code' ||
      header === 'team_key' ||
      header === 'team_code' ||
      header === 'url_key' ||
      header === 'team_url_key',
  );
  const repIndexes = headers
    .map((header, index) => ({ header, index }))
    .filter(
      ({ header }) =>
        header.includes('rep') ||
        header.includes('representative'),
    )
    .map(({ index }) => index);
  const pocIndexes = headers
    .map((header, index) => ({ header, index }))
    .filter(
      ({ header }) =>
        !header.includes('count') &&
        (header.startsWith('poc') ||
          header.includes('point_of_contact') ||
          header.includes('point_of_contacts')),
    )
    .map(({ index }) => index);

  if (teamNameIndex === -1) {
    throw new Error(
      'CSV must include a team name column (e.g. Team, Team Name, or Name)',
    );
  }

  const parsed: ParsedSeedRow[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const cells = rows[i];
    const teamName = (cells[teamNameIndex] ?? '').trim();
    if (!teamName) continue;

    const repUsernames = Array.from(
      new Set(repIndexes.flatMap((index) => parseUsernameCell(cells[index] ?? ''))),
    );
    const pocUsernames = Array.from(
      new Set(pocIndexes.flatMap((index) => parseUsernameCell(cells[index] ?? ''))),
    );
    const teamKey = teamKeyIndex >= 0 ? normalizeUsername(cells[teamKeyIndex] ?? '') : '';

    parsed.push({
      rowNumber: i + 1,
      teamName,
      teamKey: teamKey || undefined,
      repUsernames,
      pocUsernames,
    });
  }
  return parsed;
}

async function resolveExactGuildMember(
  discord: DiscordClient,
  username: string,
  cache: Map<string, DiscordMember | null>,
): Promise<DiscordMember | null> {
  const normalized = normalizeUsername(username).toLowerCase();
  if (!normalized) return null;
  if (cache.has(normalized)) return cache.get(normalized) ?? null;

  const member = await discord.findMemberByUsername(normalized);
  const exact =
    member && member.username.trim().replace(/^@+/, '').toLowerCase() === normalized
      ? member
      : null;
  cache.set(normalized, exact);
  return exact;
}

export async function runSeed(options: RunSeedOptions): Promise<SeedReport> {
  const { csvText, store, discord, apply } = options;
  const log = options.log ?? (() => undefined);
  const rows = parseSeedCsv(csvText);
  const report: SeedReport = {
    dryRun: !apply,
    plannedActions: [],
    unmatchedUsernames: [],
    conflicts: [],
    syncResults: [],
  };

  const existingTeams = await store.listTeams();
  const teamByKey = new Map(existingTeams.map((team) => [team.key.toLowerCase(), team]));
  const teamByName = new Map(existingTeams.map((team) => [team.name.trim().toLowerCase(), team]));
  const plannedTeams = new Map<string, Team>();
  const memberCache = new Map<string, DiscordMember | null>();
  const affectedUsers = new Set<string>();
  const config = getConfig();
  const seedActor = 'seed-script';

  const recordAction = (action: string) => {
    report.plannedActions.push(action);
    log(`${report.dryRun ? '[dry-run] ' : '[apply]'} ${action}`);
  };

  const resolveTeam = async (row: ParsedSeedRow): Promise<{ team: Team; created: boolean }> => {
    const byKey = row.teamKey ? teamByKey.get(row.teamKey.toLowerCase()) : undefined;
    const byName = teamByName.get(row.teamName.trim().toLowerCase());
    const existing = byKey ?? byName;
    if (existing) return { team: existing, created: false };

    const planKey = (row.teamKey ?? row.teamName).toLowerCase();
    const planned = plannedTeams.get(planKey);
    if (planned) return { team: planned, created: false };

    const team: Team = {
      pk: `TEAM#${apply ? '' : 'dry-run'}`,
      sk: 'METADATA',
      id: apply ? generateId() : `dry-run-${planKey}`,
      key: row.teamKey ?? generateTeamKey(),
      name: row.teamName,
      createdAt: new Date().toISOString(),
      discordGuildId: config.discordGuildId,
      createdBy: seedActor,
    };
    team.pk = `TEAM#${team.id}`;

    if (apply) {
      await store.createTeam(team);
    }
    plannedTeams.set(planKey, team);
    teamByKey.set(team.key.toLowerCase(), team);
    teamByName.set(team.name.trim().toLowerCase(), team);
    recordAction(`create team "${team.name}" (key: ${apply ? team.key : '<generated>'})`);
    return { team, created: true };
  };

  for (const row of rows) {
    const { team } = await resolveTeam(row);

    if (row.repUsernames.length > 1) {
      report.conflicts.push({
        rowNumber: row.rowNumber,
        teamName: row.teamName,
        message: `Multiple Team Rep usernames found (${row.repUsernames.join(', ')}); only one rep is allowed`,
      });
    }

    const repUsername = row.repUsernames[0];
    if (repUsername && row.repUsernames.length <= 1) {
      const rep = await resolveExactGuildMember(discord, repUsername, memberCache);
      if (!rep) {
        report.unmatchedUsernames.push({
          rowNumber: row.rowNumber,
          teamName: row.teamName,
          role: 'rep',
          username: repUsername,
        });
        log(
          `[unmatched] row ${row.rowNumber} team "${row.teamName}" rep "${repUsername}" does not match a guild member exactly`,
        );
      } else {
        const memberships = await store.listMembershipsByTeam(team.id);
        const currentRep = memberships.find((membership) => membership.isTeamRep);
        if (currentRep && currentRep.userId !== rep.userId) {
          report.conflicts.push({
            rowNumber: row.rowNumber,
            teamName: row.teamName,
            message: `Team already has Team Rep ${currentRep.username ?? currentRep.userId}; CSV rep is ${rep.username}`,
          });
        } else if (currentRep && currentRep.userId === rep.userId) {
          recordAction(`rep @${rep.username} already assigned to "${team.name}"`);
        } else {
          if (apply) {
            await store.acquireTeamRep({
              teamId: team.id,
              userId: rep.userId,
              username: rep.username,
              addedBy: seedActor,
            });
            affectedUsers.add(rep.userId);
          }
          recordAction(`assign Team Rep @${rep.username} to "${team.name}"`);
        }
      }
    }

    for (const pocUsername of row.pocUsernames) {
      const poc = await resolveExactGuildMember(discord, pocUsername, memberCache);
      if (!poc) {
        report.unmatchedUsernames.push({
          rowNumber: row.rowNumber,
          teamName: row.teamName,
          role: 'poc',
          username: pocUsername,
        });
        log(
          `[unmatched] row ${row.rowNumber} team "${row.teamName}" POC "${pocUsername}" does not match a guild member exactly`,
        );
        continue;
      }
      if (apply) {
        await store.addPOCMembership({
          teamId: team.id,
          userId: poc.userId,
          username: poc.username,
          addedBy: seedActor,
        });
        affectedUsers.add(poc.userId);
      }
      recordAction(`add POC @${poc.username} to "${team.name}"`);
    }
  }

  if (apply && affectedUsers.size > 0) {
    report.syncResults = await syncUsersDiscordRoles(
      discord,
      store,
      Array.from(affectedUsers),
    );
    for (const sync of report.syncResults) {
      if (!sync.ok) {
        log(
          `[sync-failed] user ${sync.userId}: ${sync.error ?? 'unknown error'} (can be retried)`,
        );
      }
    }
  }

  return report;
}

function usage(): string {
  return [
    'Usage: bun run seed -- --csv <path> [--apply]',
    '',
    'Imports teams, Team Reps, and POCs from a Google Sheet CSV export.',
    'Defaults to dry-run mode; pass --apply to write changes to DynamoDB and sync Discord roles.',
    'Usernames that do not match a guild member exactly are flagged and skipped.',
  ].join('\n');
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let csvPath = '';
  let apply = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--apply') {
      apply = true;
    } else if (arg === '--csv' || arg === '-c') {
      csvPath = args[i + 1] ?? '';
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    } else if (!arg.startsWith('-') && !csvPath) {
      csvPath = arg;
    }
  }

  if (!csvPath) {
    console.error(usage());
    process.exit(2);
  }

  try {
    const csvText = readFileSync(csvPath, 'utf8');
    const report = await runSeed({
      csvText,
      store: getDataStore(),
      discord: getDiscordClient(),
      apply,
      log: (line) => console.log(line),
    });

    console.log('');
    console.log(
      `${report.dryRun ? 'Dry run complete' : 'Seed complete'}: ${report.plannedActions.length} action(s)`,
    );
    if (report.unmatchedUsernames.length > 0) {
      console.log(`Flagged ${report.unmatchedUsernames.length} unmatched username(s):`);
      for (const unmatched of report.unmatchedUsernames) {
        console.log(
          `  - row ${unmatched.rowNumber} [${unmatched.teamName}] ${unmatched.role}: ${unmatched.username}`,
        );
      }
    }
    if (report.conflicts.length > 0) {
      console.log(`Conflicts/warnings: ${report.conflicts.length}`);
      for (const conflict of report.conflicts) {
        console.log(
          `  - row ${conflict.rowNumber} [${conflict.teamName}]: ${conflict.message}`,
        );
      }
    }
    const failedSyncs = report.syncResults.filter((sync) => !sync.ok);
    if (failedSyncs.length > 0) {
      console.log(`Discord sync failures (retryable): ${failedSyncs.length}`);
    }
    if (
      report.unmatchedUsernames.length > 0 ||
      report.conflicts.length > 0 ||
      failedSyncs.length > 0
    ) {
      process.exit(1);
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
