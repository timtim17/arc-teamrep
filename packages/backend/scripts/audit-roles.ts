import { getDiscordClient } from '../src/lib/discord';
import { auditDiscordRoles, fixRoleDrift, formatRoleAuditReport } from '../src/lib/role-audit';
import { getDataStore } from '../src/lib/store';

function usage(): string {
  return [
    'Usage: bun run audit-roles [--fix]',
    '',
    'Compares DynamoDB Team Rep/POC memberships with Discord roles.',
    'Reports drift only by default; pass --fix to reconcile missing/unexpected roles.',
  ].join('\n');
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(usage());
    process.exit(0);
  }
  const fix = args.includes('--fix');
  const store = getDataStore();
  const discord = getDiscordClient();

  try {
    let report = await auditDiscordRoles({ store, discord });
    console.log(formatRoleAuditReport(report));

    if (fix && report.drift.length > 0) {
      const results = await fixRoleDrift({ report, store, discord });
      for (const result of results) {
        if (result.ok) {
          console.log(
            `[fix] ${result.userId}: added [${result.addedRoles.join(', ')}], removed [${result.removedRoles.join(', ')}]`,
          );
        } else {
          console.error(`[fix-failed] ${result.userId}: ${result.error ?? 'unknown error'}`);
        }
      }
      report = await auditDiscordRoles({ store, discord });
      console.log('');
      console.log(formatRoleAuditReport(report));
    }

    if (report.drift.length > 0) {
      process.exit(1);
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
