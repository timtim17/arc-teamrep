import { REST, type RESTOptions } from '@discordjs/rest';
import {
  Routes,
  type APIGuildMember,
  type APIUser,
  type RESTPostOAuth2AccessTokenResult,
} from 'discord-api-types/v10';
import { getConfig } from './config';
import { ExternalServiceError } from './errors';
import type { DiscordMember } from './types';

export interface DiscordOAuthTokens {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  scope: string;
}

export interface DiscordClient {
  getAuthorizeUrl(state: string): string;
  exchangeCode(code: string): Promise<DiscordOAuthTokens>;
  getAuthenticatedMember(accessToken: string): Promise<DiscordMember>;
  getMemberById(userId: string): Promise<DiscordMember | null>;
  searchMembers(query: string): Promise<DiscordMember[]>;
  listMembers(): Promise<DiscordMember[]>;
  addRole(userId: string, roleId: string): Promise<void>;
  removeRole(userId: string, roleId: string): Promise<void>;
  sendChannelMessage(channelId: string, content: string): Promise<void>;
}

function getHttpStatus(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    return typeof status === 'number' ? status : undefined;
  }
  return undefined;
}

function toDiscordMember(user: APIUser, roles: string[]): DiscordMember {
  return {
    userId: user.id,
    username: user.username,
    globalName: user.global_name ?? null,
    avatar: user.avatar ?? null,
    roles,
  };
}

export class LiveDiscordClient implements DiscordClient {
  private botRest: REST | null = null;
  private botRestToken: string | null = null;

  constructor(private readonly restOptions: Partial<RESTOptions> = {}) {}

  private get config() {
    return getConfig();
  }

  private getBotRest(): REST {
    const token = this.config.discordBotToken;
    if (!this.botRest || this.botRestToken !== token) {
      // Reuse one REST instance so @discordjs/rest can share per-route rate-limit buckets.
      this.botRest = new REST({ version: '10', ...this.restOptions }).setToken(token);
      this.botRestToken = token;
    }
    return this.botRest;
  }

  private getOAuthRest(accessToken: string): REST {
    return new REST({ version: '10', authPrefix: 'Bearer', ...this.restOptions }).setToken(
      accessToken,
    );
  }

  getAuthorizeUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: this.config.discordClientId,
      redirect_uri: this.config.discordRedirectUri,
      response_type: 'code',
      scope: 'identify guilds.members.read',
      state,
    });
    return `https://discord.com/oauth2/authorize?${params.toString()}`;
  }

  async exchangeCode(code: string): Promise<DiscordOAuthTokens> {
    const rest = new REST({ version: '10', ...this.restOptions });
    const body = new URLSearchParams({
      client_id: this.config.discordClientId,
      client_secret: this.config.discordClientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.config.discordRedirectUri,
    });

    try {
      const data = (await rest.post(Routes.oauth2TokenExchange(), {
        auth: false,
        passThroughBody: true,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      })) as RESTPostOAuth2AccessTokenResult;

      return {
        accessToken: data.access_token,
        tokenType: data.token_type,
        expiresIn: data.expires_in,
        scope: data.scope,
      };
    } catch (err) {
      throw new ExternalServiceError(
        'Failed to exchange Discord OAuth code',
        getHttpStatus(err) ?? 502,
      );
    }
  }

  async getAuthenticatedMember(accessToken: string): Promise<DiscordMember> {
    const rest = this.getOAuthRest(accessToken);
    try {
      const [user, member] = await Promise.all([
        rest.get(Routes.user('@me')) as Promise<APIUser>,
        rest
          .get(Routes.userGuildMember(this.config.discordGuildId))
          .catch(() => null) as Promise<APIGuildMember | null>,
      ]);

      return toDiscordMember(user, member?.roles ?? []);
    } catch (err) {
      throw new ExternalServiceError(
        'Failed to fetch Discord user profile',
        getHttpStatus(err) ?? 502,
      );
    }
  }

  async getMemberById(userId: string): Promise<DiscordMember | null> {
    try {
      const member = (await this.getBotRest().get(
        Routes.guildMember(this.config.discordGuildId, userId),
      )) as APIGuildMember;

      if (!member.user) return null;
      return toDiscordMember(member.user, member.roles ?? []);
    } catch (err) {
      if (getHttpStatus(err) === 404) return null;
      throw new ExternalServiceError(
        'Failed to fetch Discord guild member',
        getHttpStatus(err) ?? 502,
      );
    }
  }

  async searchMembers(queryText: string): Promise<DiscordMember[]> {
    const normalized = queryText.trim().replace(/^@/, '').toLowerCase();
    if (!normalized) return [];

    try {
      const query = new URLSearchParams({ query: normalized, limit: '10' });
      const members = (await this.getBotRest().get(
        Routes.guildMembersSearch(this.config.discordGuildId),
        { query },
      )) as APIGuildMember[];

      return members
        .filter((m): m is APIGuildMember & { user: APIUser } => Boolean(m.user))
        .map((m) => toDiscordMember(m.user, m.roles ?? []));
    } catch (err) {
      throw new ExternalServiceError(
        'Failed to search Discord guild members',
        getHttpStatus(err) ?? 502,
      );
    }
  }

  async listMembers(): Promise<DiscordMember[]> {
    const members: DiscordMember[] = [];
    let after = '0';
    try {
      for (;;) {
        const query = new URLSearchParams({ limit: '1000', after });
        const page = (await this.getBotRest().get(Routes.guildMembers(this.config.discordGuildId), {
          query,
        })) as APIGuildMember[];
        const withUsers = page.filter((m): m is APIGuildMember & { user: APIUser } =>
          Boolean(m.user),
        );
        for (const member of withUsers) {
          members.push(toDiscordMember(member.user, member.roles ?? []));
        }
        if (page.length < 1000) break;
        const lastId = page[page.length - 1]?.user?.id;
        if (!lastId || lastId === after) break;
        after = lastId;
      }
      return members;
    } catch (err) {
      throw new ExternalServiceError(
        'Failed to list Discord guild members',
        getHttpStatus(err) ?? 502,
      );
    }
  }

  async sendChannelMessage(channelId: string, content: string): Promise<void> {
    try {
      await this.getBotRest().post(Routes.channelMessages(channelId), {
        body: { content },
      });
    } catch (err) {
      throw new ExternalServiceError(
        'Failed to send Discord channel message',
        getHttpStatus(err) ?? 502,
      );
    }
  }

  async addRole(userId: string, roleId: string): Promise<void> {
    try {
      await this.getBotRest().put(
        Routes.guildMemberRole(this.config.discordGuildId, userId, roleId),
      );
    } catch (err) {
      const status = getHttpStatus(err);
      throw new ExternalServiceError(
        `Failed to add Discord role (${status ?? 'unknown'})`,
        status ?? 502,
      );
    }
  }

  async removeRole(userId: string, roleId: string): Promise<void> {
    try {
      await this.getBotRest().delete(
        Routes.guildMemberRole(this.config.discordGuildId, userId, roleId),
      );
    } catch (err) {
      const status = getHttpStatus(err);
      throw new ExternalServiceError(
        `Failed to remove Discord role (${status ?? 'unknown'})`,
        status ?? 502,
      );
    }
  }
}

export class MockDiscordClient implements DiscordClient {
  private members = new Map<string, DiscordMember>();

  constructor() {
    const config = getConfig();
    const seed: DiscordMember[] = [
      {
        userId: '100000000000000001',
        username: 'arc_operator',
        globalName: 'ARC Operator (Dev)',
        roles: [config.discordOperatorRoleId],
      },
      {
        userId: '100000000000000002',
        username: 'team_rep_demo',
        globalName: 'Team Rep Demo',
        roles: [config.discordTeamRepRoleId],
      },
      {
        userId: '100000000000000003',
        username: 'poc_demo',
        globalName: 'POC Demo',
        roles: [config.discordPocRoleId],
      },
      {
        userId: '100000000000000004',
        username: 'student_member',
        globalName: 'Student Member',
        roles: [],
      },
    ];
    for (const member of seed) {
      this.members.set(member.userId, member);
    }
  }

  seedMember(member: DiscordMember): void {
    this.members.set(member.userId, { ...member, roles: [...member.roles] });
  }

  getAuthorizeUrl(state: string): string {
    return `/auth/mock?state=${encodeURIComponent(state)}`;
  }

  async exchangeCode(code: string): Promise<DiscordOAuthTokens> {
    return {
      accessToken: `mock-token:${code}`,
      tokenType: 'Bearer',
      expiresIn: 604800,
      scope: 'identify guilds.members.read',
    };
  }

  async getAuthenticatedMember(accessToken: string): Promise<DiscordMember> {
    const userId = accessToken.replace(/^mock-token:/, '');
    const found = this.members.get(userId);
    if (found) {
      return { ...found, roles: [...found.roles] };
    }
    return {
      userId: userId || '100000000000000004',
      username: 'student_member',
      globalName: 'Student Member',
      roles: [],
    };
  }

  async getMemberById(userId: string): Promise<DiscordMember | null> {
    const found = this.members.get(userId);
    return found ? { ...found, roles: [...found.roles] } : null;
  }

  async searchMembers(query: string): Promise<DiscordMember[]> {
    const normalized = query.trim().replace(/^@/, '').toLowerCase();
    if (!normalized) return [];
    return Array.from(this.members.values())
      .filter(
        (member) =>
          member.username.toLowerCase().includes(normalized) ||
          (member.globalName ?? '').toLowerCase().includes(normalized),
      )
      .map((member) => ({ ...member, roles: [...member.roles] }));
  }

  async listMembers(): Promise<DiscordMember[]> {
    return Array.from(this.members.values()).map((member) => ({
      ...member,
      roles: [...member.roles],
    }));
  }

  messages: Array<{ channelId: string; content: string }> = [];

  async sendChannelMessage(channelId: string, content: string): Promise<void> {
    this.messages.push({ channelId, content });
  }

  async addRole(userId: string, roleId: string): Promise<void> {
    const member = this.members.get(userId);
    if (!member) {
      throw new ExternalServiceError(`Mock Discord member not found: ${userId}`, 404);
    }
    if (!member.roles.includes(roleId)) {
      member.roles.push(roleId);
    }
  }

  async removeRole(userId: string, roleId: string): Promise<void> {
    const member = this.members.get(userId);
    if (!member) {
      throw new ExternalServiceError(`Mock Discord member not found: ${userId}`, 404);
    }
    member.roles = member.roles.filter((r) => r !== roleId);
  }
}

const globalForDiscord = globalThis as unknown as { __arcDiscordClient?: DiscordClient };

export function getDiscordClient(): DiscordClient {
  if (!globalForDiscord.__arcDiscordClient) {
    const config = getConfig();
    globalForDiscord.__arcDiscordClient =
      config.discordApiMode === 'live' ? new LiveDiscordClient() : new MockDiscordClient();
  }
  return globalForDiscord.__arcDiscordClient;
}

export function setDiscordClient(client: DiscordClient): void {
  globalForDiscord.__arcDiscordClient = client;
}
