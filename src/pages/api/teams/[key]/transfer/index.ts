import type { APIRoute } from 'astro';
import { logAuditEvent } from '../../../../../lib/audit';
import { requireSession, requireTeamByKey } from '../../../../../lib/auth';
import { getConfig } from '../../../../../lib/config';
import { generateToken } from '../../../../../lib/crypto';
import { getDiscordClient } from '../../../../../lib/discord';
import { errorResponse, jsonResponse } from '../../../../../lib/errors';
import { requireTeamRepActor } from '../../../../../lib/roles';
import { getDataStore } from '../../../../../lib/store';
import type { PendingTransfer } from '../../../../../lib/types';

const TRANSFER_TTL_SECONDS = 60 * 60 * 24; // 24 hours

export const POST: APIRoute = async ({ params, locals }) => {
  try {
    const session = requireSession(locals);
    const store = getDataStore();
    const discord = getDiscordClient();
    const config = getConfig();
    const team = await requireTeamByKey(store, params.key);

    // Authorize against DynamoDB membership for this specific team.
    await requireTeamRepActor(team, session, discord, store);

    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = generateToken(24);
    const transfer: PendingTransfer = {
      pk: `TRANSFER#${team.id}`,
      sk: 'PENDING',
      teamId: team.id,
      fromUserId: session.userId,
      toUserId: '',
      token,
      expiresAt: nowSeconds + TRANSFER_TTL_SECONDS,
      createdAt: new Date().toISOString(),
    };

    await store.savePendingTransfer(transfer);

    logAuditEvent({
      eventType: 'TEAM_REP_TRANSFER_INITIATED',
      actorUserId: session.userId,
      teamId: team.id,
    });

    const transferPath = `/transfer/${encodeURIComponent(token)}`;
    return jsonResponse(
      {
        transfer: {
          teamId: transfer.teamId,
          fromUserId: transfer.fromUserId,
          token: transfer.token,
          expiresAt: transfer.expiresAt,
          transferPath,
          transferUrl: `${config.appUrl}${transferPath}`,
        },
      },
      201,
    );
  } catch (err) {
    return errorResponse(err);
  }
};
