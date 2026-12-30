import { afterAll, beforeAll, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import {
  activeTransferResponseSchema,
  apiErrorSchema,
  createTeamResponseSchema,
  healthResponseSchema,
  sessionResponseSchema,
  teamListResponseSchema,
  teamRoleStatusSchema,
  transferInitiationResponseSchema,
  transferInviteResponseSchema,
} from '@arc-team-manager/shared';
import { app } from '../src/app';
import { assertProductionConfig, getConfig } from '../src/lib/config';
import { MockDiscordClient } from '../src/lib/discord';
import { MemoryDataStore } from '../src/lib/store';
import { setDataStore } from '../src/lib/store';
import { setDiscordClient } from '../src/lib/discord';

const OPERATOR_ID = '100000000000000001';
const REP_ID = '100000000000000002';
const POC_ID = '100000000000000003';
const STUDENT_ID = '100000000000000004';

class TestClient {
  private cookies = new Map<string, string>();

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);

    const cookieHeader = Array.from(this.cookies.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
    if (cookieHeader) headers.set('Cookie', cookieHeader);

    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const csrf = this.cookies.get('arc_csrf');
      if (csrf) headers.set('X-CSRF-Token', csrf);
    }

    if (init.body != null && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await app.request(path, {
      method,
      headers,
      body: init.body as string | undefined,
    });

    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];

    for (const setCookie of setCookies) {
      const [pair, ...attributes] = setCookie.split(';');
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired =
        attributes.some((attr) => attr.trim().toLowerCase() === 'max-age=0') || value === '';
      if (expired) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }

    return res;
  }

  async json<T = Record<string, unknown>>(
    path: string,
    init: RequestInit = {},
  ): Promise<{ res: Response; data: T }> {
    const res = await this.request(path, init);
    const data = (await res.json()) as T;
    return { res, data };
  }

  async login(userId: string): Promise<void> {
    const first = await this.request('/api/auth/session');
    expect(first.status).toBe(200);
    const { res } = await this.json('/api/auth/mock', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
    expect(res.status).toBe(200);
  }
}

const originalEnv = { ...process.env };

beforeAll(() => {
  process.env.NODE_ENV = 'test';
  delete process.env.STAGE;
  process.env.DISCORD_API_MODE = 'mock';
  process.env.DATA_STORE_MODE = 'memory';
  process.env.DISCORD_OPERATOR_ROLE_ID = 'role-operator';
  process.env.DISCORD_SERVER_DEV_ROLE_ID = 'role-server-dev';
  process.env.DISCORD_TEAM_REP_ROLE_ID = 'role-team-rep';
  process.env.DISCORD_POC_ROLE_ID = 'role-poc';
  process.env.PUBLIC_APP_URL = 'http://localhost:4321';
  process.env.JWT_SECRET = 'route-test-jwt-secret-that-is-long-enough';
  process.env.CSRF_SECRET = 'route-test-csrf-secret-that-is-long-enough';
});

afterAll(() => {
  process.env = { ...originalEnv };
});

let discord = new MockDiscordClient();

beforeEach(() => {
  setDataStore(new MemoryDataStore());
  discord = new MockDiscordClient();
  setDiscordClient(discord);
});

async function createTeam(client: TestClient, name = 'Route Test Team') {
  const { res, data } = await client.json('/api/teams', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  expect(res.status).toBe(201);
  return createTeamResponseSchema.parse(data).team;
}

describe('Hono routes via app.request()', () => {
  it('serves GET /api/health with expected modes', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    const data = healthResponseSchema.parse(await res.json());
    expect(data.status).toBe('ok');
    expect(data.dataStoreMode).toBe('memory');
    expect(data.discordApiMode).toBe('mock');
    expect(typeof data.timestamp).toBe('string');
  });

  it('enforces double-submit CSRF and sets session/CSRF cookies', async () => {
    const noCsrf = await app.request('/api/auth/mock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: OPERATOR_ID }),
    });
    expect(noCsrf.status).toBe(403);
    expect(((await noCsrf.json()) as { code: string }).code).toBe('CSRF_INVALID');

    const client = new TestClient();
    const initial = await client.request('/api/auth/session');
    const csrfCookie = initial.headers.getSetCookie().find((c) => c.startsWith('arc_csrf='));
    expect(csrfCookie).toContain('SameSite=Lax');
    expect(csrfCookie).not.toContain('HttpOnly');

    const loginRes = await client.request('/api/auth/mock', {
      method: 'POST',
      body: JSON.stringify({ userId: OPERATOR_ID }),
    });
    expect(loginRes.status).toBe(200);
    const sessionCookie = loginRes.headers.getSetCookie().find((c) => c.startsWith('arc_session='));
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Lax');
    expect(sessionCookie).toContain('Path=/');

    const { data: rawSession } = await client.json('/api/auth/session');
    const session = sessionResponseSchema.parse(rawSession);
    expect(session.authenticated).toBe(true);
    expect(session.user?.userId).toBe(OPERATOR_ID);
    expect(session.user?.isOperator).toBe(true);
    expect(session.user?.repTeams).toEqual([]);
    expect(session.csrfToken.length).toBeGreaterThan(0);

    const logout = await client.request('/api/auth/logout', { method: 'POST' });
    expect(logout.status).toBe(200);
    const { data: rawAfterLogout } = await client.json('/api/auth/session');
    const afterLogout = sessionResponseSchema.parse(rawAfterLogout);
    expect(afterLogout.authenticated).toBe(false);
    expect(afterLogout.user).toBeNull();
  });

  it('creates and lists teams for operators, and rejects non-operators', async () => {
    const operator = new TestClient();
    await operator.login(OPERATOR_ID);
    const team = await createTeam(operator, 'Operator Team');
    expect(team.name).toBe('Operator Team');
    expect(team.key).toMatch(/^[A-Za-z0-9_-]{22}$/);

    const { res: listRes, data: rawList } = await operator.json('/api/teams');
    const list = teamListResponseSchema.parse(rawList);
    expect(listRes.status).toBe(200);
    expect(list.teams.find((t) => t.id === team.id)?.pocCount).toBe(0);

    const { res: statusRes, data: rawStatus } = await operator.json(`/api/teams/${team.key}`);
    const status = teamRoleStatusSchema.parse(rawStatus);
    expect(statusRes.status).toBe(200);
    expect(status.team.name).toBe('Operator Team');
    expect(status.isOperator).toBe(true);

    const { res: notFoundRes, data: rawNotFound } = await operator.json(
      '/api/teams/missing-team-key',
    );
    const notFound = apiErrorSchema.parse(rawNotFound);
    expect(notFoundRes.status).toBe(404);
    expect(notFound.code).toBe('NOT_FOUND');

    const { res: unknownRes, data: rawUnknown } = await operator.json('/api/nope');
    const unknown = apiErrorSchema.parse(rawUnknown);
    expect(unknownRes.status).toBe(404);
    expect(unknown.code).toBe('NOT_FOUND');

    const student = new TestClient();
    await student.login(STUDENT_ID);
    const { res: forbiddenRes } = await student.json('/api/teams', {
      method: 'POST',
      body: JSON.stringify({ name: 'Should Fail' }),
    });
    expect(forbiddenRes.status).toBe(403);

    const unauthRes = await app.request('/api/teams');
    expect(unauthRes.status).toBe(401);
  });

  it('uses signed session roles for session bootstrap and DB-only checks for transfers', async () => {
    const operator = new TestClient();
    await operator.login(OPERATOR_ID);
    const team = await createTeam(operator, 'No Discord Call Team');

    const rep = new TestClient();
    await rep.login(REP_ID);
    await rep.request(`/api/teams/${team.key}/acquire`, { method: 'POST' });

    const getMemberSpy = spyOn(discord, 'getMemberById').mockRejectedValue(
      new Error('Discord should not be called'),
    );

    const { res: sessionRes, data: session } = await operator.json<{
      authenticated: boolean;
      user: { isOperator: boolean };
    }>('/api/auth/session');
    expect(sessionRes.status).toBe(200);
    expect(session.authenticated).toBe(true);
    expect(session.user.isOperator).toBe(true);

    const { res: transferRes } = await rep.json(`/api/teams/${team.key}/transfer`, {
      method: 'POST',
    });
    expect(transferRes.status).toBe(201);
    expect(getMemberSpy).not.toHaveBeenCalled();
    getMemberSpy.mockRestore();
  });

  it('revokes operator routes when the Discord admin role is removed', async () => {
    const operator = new TestClient();
    await operator.login(OPERATOR_ID);

    discord.seedMember({ userId: OPERATOR_ID, username: 'arc_operator', roles: [] });

    const { res: listRes } = await operator.json('/api/teams');
    expect(listRes.status).toBe(403);
    const { res: createRes } = await operator.json('/api/teams', {
      method: 'POST',
      body: JSON.stringify({ name: 'Should Not Create' }),
    });
    expect(createRes.status).toBe(403);
  });

  it('supports acquire, POC add/remove, and self-removal with team-scoped checks', async () => {
    const operator = new TestClient();
    await operator.login(OPERATOR_ID);
    const team = await createTeam(operator, 'POC Flow Team');

    const rep = new TestClient();
    await rep.login(REP_ID);
    const { res: acquireRes, data: acquire } = await rep.json<{
      ok: boolean;
      membership: { isTeamRep: boolean; isPOC: boolean };
      status: { canManagePOCs: boolean; canTransferTeamRep: boolean };
    }>(`/api/teams/${team.key}/acquire`, { method: 'POST' });
    expect(acquireRes.status).toBe(200);
    expect(acquire.ok).toBe(true);
    expect(acquire.membership.isTeamRep).toBe(true);
    expect(acquire.membership.isPOC).toBe(true);
    expect(acquire.status.canManagePOCs).toBe(true);
    expect(acquire.status.canTransferTeamRep).toBe(true);

    const student = new TestClient();
    await student.login(STUDENT_ID);
    const { res: conflictRes, data: conflict } = await student.json<{ code: string }>(
      `/api/teams/${team.key}/acquire`,
      { method: 'POST' },
    );
    expect(conflictRes.status).toBe(409);
    expect(conflict.code).toBe('CONFLICT');

    const { res: addRes, data: add } = await rep.json<{ poc: { userId: string; isPOC: boolean } }>(
      `/api/teams/${team.key}/poc`,
      { method: 'POST', body: JSON.stringify({ username: 'poc_demo' }) },
    );
    expect(addRes.status).toBe(201);
    expect(add.poc.userId).toBe(POC_ID);
    expect(add.poc.isPOC).toBe(true);

    const { res: removeRes } = await rep.json(`/api/teams/${team.key}/poc/${POC_ID}`, {
      method: 'DELETE',
    });
    expect(removeRes.status).toBe(200);

    const { res: addStudentRes } = await rep.json(`/api/teams/${team.key}/poc`, {
      method: 'POST',
      body: JSON.stringify({ username: 'student_member' }),
    });
    expect(addStudentRes.status).toBe(201);

    const { res: selfRemoveRes, data: selfRemove } = await student.json<{
      removedFromTeams: string[];
    }>('/api/roles/poc/remove', { method: 'POST' });
    expect(selfRemoveRes.status).toBe(200);
    expect(selfRemove.removedFromTeams).toContain(team.id);

    const { res: repSelfRemoveRes } = await rep.json('/api/roles/poc/remove', { method: 'POST' });
    expect(repSelfRemoveRes.status).toBe(403);
  });

  it('requires confirmation for fuzzy Discord username matches before adding a POC', async () => {
    const operator = new TestClient();
    await operator.login(OPERATOR_ID);
    const team = await createTeam(operator, 'Fuzzy Match Team');

    const rep = new TestClient();
    await rep.login(REP_ID);
    await rep.request(`/api/teams/${team.key}/acquire`, { method: 'POST' });

    const { res: confirmRes, data: confirm } = await rep.json<{
      code: string;
      candidates: Array<{ userId: string; username: string }>;
    }>(`/api/teams/${team.key}/poc`, {
      method: 'POST',
      body: JSON.stringify({ username: 'student' }),
    });
    expect(confirmRes.status).toBe(409);
    expect(confirm.code).toBe('USERNAME_CONFIRMATION_REQUIRED');
    expect(confirm.candidates.map((candidate) => candidate.userId)).toContain(STUDENT_ID);

    const { data: before } = await rep.json<{ pocs: Array<{ userId: string }> }>(
      `/api/teams/${team.key}/status`,
    );
    expect(before.pocs.some((poc) => poc.userId === STUDENT_ID)).toBe(false);

    const { res: addRes, data: add } = await rep.json<{ poc: { userId: string } }>(
      `/api/teams/${team.key}/poc`,
      {
        method: 'POST',
        body: JSON.stringify({ username: 'student', confirmUserId: STUDENT_ID }),
      },
    );
    expect(addRes.status).toBe(201);
    expect(add.poc.userId).toBe(STUDENT_ID);

    const { res: missingRes } = await rep.json(`/api/teams/${team.key}/poc`, {
      method: 'POST',
      body: JSON.stringify({ username: 'nobody_at_all' }),
    });
    expect(missingRes.status).toBe(404);
  });

  it('supports transfer initiation, token redemption, and read-only transfer lookups', async () => {
    const operator = new TestClient();
    await operator.login(OPERATOR_ID);
    const team = await createTeam(operator, 'Transfer Flow Team');

    const rep = new TestClient();
    await rep.login(REP_ID);
    await rep.request(`/api/teams/${team.key}/acquire`, { method: 'POST' });

    const { res: emptyRes, data: rawEmpty } = await rep.json(`/api/teams/${team.key}/transfer`);
    const empty = activeTransferResponseSchema.parse(rawEmpty);
    expect(emptyRes.status).toBe(200);
    expect(empty.transfer).toBeNull();

    const { res: initiateRes, data: rawInitiated } = await rep.json(
      `/api/teams/${team.key}/transfer`,
      { method: 'POST' },
    );
    const initiated = transferInitiationResponseSchema.parse(rawInitiated);
    expect(initiateRes.status).toBe(201);
    expect(initiated.transfer.transferPath).toBe(`/transfer/${initiated.transfer.token}`);
    expect(initiated.transfer.transferUrl).toBe(
      `http://localhost:4321${initiated.transfer.transferPath}`,
    );

    const { data: rawActive } = await rep.json(`/api/teams/${team.key}/transfer`);
    const active = activeTransferResponseSchema.parse(rawActive);
    expect(active.transfer?.token).toBe(initiated.transfer.token);

    const student = new TestClient();
    await student.login(STUDENT_ID);
    const { res: nonRepLookupRes } = await student.json(`/api/teams/${team.key}/transfer`);
    expect(nonRepLookupRes.status).toBe(403);

    const { res: inviteRes, data: rawInvite } = await student.json(
      `/api/transfer/${initiated.transfer.token}`,
    );
    const invite = transferInviteResponseSchema.parse(rawInvite);
    expect(inviteRes.status).toBe(200);
    expect(invite.team.key).toBe(team.key);
    expect(invite.team.name).toBe('Transfer Flow Team');
    expect(invite.fromUserId).toBe(REP_ID);

    const { res: confirmRes, data: confirmed } = await student.json<{
      ok: boolean;
      newTeamRepUserId: string;
    }>('/api/transfer/confirm', {
      method: 'POST',
      body: JSON.stringify({ token: initiated.transfer.token }),
    });
    expect(confirmRes.status).toBe(200);
    expect(confirmed.ok).toBe(true);
    expect(confirmed.newTeamRepUserId).toBe(STUDENT_ID);

    const { data: status } = await student.json<{
      isTeamRep: boolean;
      isPOC: boolean;
      pocs: Array<{ userId: string; isTeamRep: boolean; isPOC: boolean }>;
    }>(`/api/teams/${team.key}/status`);
    expect(status.isTeamRep).toBe(true);
    expect(status.isPOC).toBe(true);
    const outgoing = status.pocs.find((poc) => poc.userId === REP_ID);
    expect(outgoing).toMatchObject({ isTeamRep: false, isPOC: true });

    const { res: usedRes } = await student.json(`/api/transfer/${initiated.transfer.token}`);
    expect(usedRes.status).toBe(404);

    const { data: second } = await student.json<{ transfer: { token: string } }>(
      `/api/teams/${team.key}/transfer`,
      { method: 'POST' },
    );
    const { res: teamConfirmRes } = await operator.json(`/api/teams/${team.key}/transfer/confirm`, {
      method: 'POST',
      body: JSON.stringify({ token: second.transfer.token }),
    });
    expect(teamConfirmRes.status).toBe(200);

    const { res: wrongTokenRes } = await rep.json(`/api/teams/${team.key}/transfer/confirm`, {
      method: 'POST',
      body: JSON.stringify({ token: 'wrong-token' }),
    });
    expect(wrongTokenRes.status).toBe(404);
  });

  it('fails fast when production is misconfigured', () => {
    const base = getConfig();
    const prod = {
      ...base,
      isProd: true,
      dataStoreMode: 'dynamodb' as const,
      discordApiMode: 'live' as const,
      jwtSecret: 'a-strong-production-jwt-secret-with-32-plus-chars',
    };

    expect(() => assertProductionConfig({ ...prod, dataStoreMode: 'memory' })).toThrow(
      /DATA_STORE_MODE=dynamodb/,
    );
    expect(() => assertProductionConfig({ ...prod, discordApiMode: 'mock' })).toThrow(
      /DISCORD_API_MODE=live/,
    );
    expect(() =>
      assertProductionConfig({
        ...prod,
        jwtSecret: 'dev-only-jwt-secret-change-in-production-32bytes',
      }),
    ).toThrow(/JWT_SECRET/);
    expect(() => assertProductionConfig({ ...prod, jwtSecret: 'too-short' })).toThrow(/JWT_SECRET/);
    expect(() => assertProductionConfig(prod)).not.toThrow();

    const prevNodeEnv = process.env.NODE_ENV;
    const prevMode = process.env.DATA_STORE_MODE;
    const prevStage = process.env.STAGE;
    process.env.NODE_ENV = 'production';
    process.env.DATA_STORE_MODE = 'memory';
    delete process.env.STAGE;
    try {
      expect(() => assertProductionConfig()).toThrow(/DATA_STORE_MODE=dynamodb/);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      process.env.DATA_STORE_MODE = prevMode;
      if (prevStage === undefined) delete process.env.STAGE;
      else process.env.STAGE = prevStage;
    }
  });
});
