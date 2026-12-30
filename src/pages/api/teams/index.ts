import type { APIRoute } from 'astro';
import { z } from 'zod';
import { logAuditEvent } from '../../../lib/audit';
import { requireOperator } from '../../../lib/auth';
import { getConfig } from '../../../lib/config';
import { generateId, generateTeamKey } from '../../../lib/crypto';
import { errorResponse, jsonResponse, ValidationError } from '../../../lib/errors';
import { getDataStore } from '../../../lib/store';
import type { Team } from '../../../lib/types';

const CreateTeamSchema = z.object({
  name: z.string().trim().min(2, 'Team name must be at least 2 characters').max(80),
});

export const GET: APIRoute = async ({ locals }) => {
  try {
    requireOperator(locals);
    const store = getDataStore();
    const teams = await store.listTeams();
    const config = getConfig();

    const enriched = await Promise.all(
      teams.map(async (team) => {
        const memberships = await store.listMembershipsByTeam(team.id);
        const pocCount = memberships.filter((membership) => membership.isPOC).length;
        return {
          ...team,
          url: `${config.appUrl}/teams/${team.key}`,
          path: `/teams/${team.key}`,
          pocCount,
        };
      }),
    );

    return jsonResponse({ teams: enriched });
  } catch (err) {
    return errorResponse(err);
  }
};

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const session = requireOperator(locals);
    const rawBody = await request.json().catch(() => null);
    const parsed = CreateTeamSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid team name');
    }

    const store = getDataStore();
    const config = getConfig();
    const id = generateId();
    const key = generateTeamKey();

    const team: Team = {
      pk: `TEAM#${id}`,
      sk: 'METADATA',
      id,
      key,
      name: parsed.data.name,
      createdAt: new Date().toISOString(),
      discordGuildId: config.discordGuildId,
      createdBy: session.userId,
    };

    await store.createTeam(team);

    logAuditEvent({
      eventType: 'TEAM_CREATED',
      actorUserId: session.userId,
      teamId: team.id,
      details: { name: team.name, key: team.key },
    });

    return jsonResponse(
      {
        team: {
          ...team,
          url: `${config.appUrl}/teams/${team.key}`,
          path: `/teams/${team.key}`,
        },
      },
      201,
    );
  } catch (err) {
    return errorResponse(err);
  }
};
