import type { FastifyRequest } from "fastify";

import type {
  GiveawayCreateInput,
  GiveawayEntry,
  GiveawaySummary,
  GiveawayUpdateInput,
  GuildSummary,
  LeaderboardEntry,
  PublicLeaderboard,
  SessionUser,
  SettingUpdateInput,
  SettingValueResponse,
  SetupInvitation,
  TicketDetail,
  TicketSummary,
  TicketTranscript,
  StatusSnapshot,
  HealthResponse,
  ManifestDocument,
} from "@openbotia/sdk";

export type AuthorizationPolicy =
  | { kind: "public" }
  | { kind: "session" }
  | { kind: "operator" }
  | {
      kind: "tenant";
      scope?: string;
      access?: "member" | "manage_server";
    };

export interface SessionRecord {
  idHash: string;
  user: SessionUser;
  csrfToken: string;
  encryptedTokens: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  lastAuthenticatedAt: number;
  operator: boolean;
}

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface OAuthFlow {
  idHash: string;
  stateHash: string;
  verifier: string;
  redirectPath: string;
  createdAt: number;
  expiresAt: number;
}

export interface SessionPrincipal {
  kind: "session";
  user: SessionUser;
  session: SessionRecord;
  tokens: SessionTokens;
  operator: boolean;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  botId: string;
  guildId: string;
  creatorId: string;
  scopes: readonly string[];
  createdAt: string;
  lastUsedAt?: string;
}

export interface ApiKeyPrincipal {
  kind: "api-key";
  key: ApiKeyRecord;
}

export type Principal = SessionPrincipal | ApiKeyPrincipal;

export interface TenantContext {
  botId: string;
  guildId: string;
  actor: {
    id: string;
    kind: "member" | "api";
  };
  source: "dashboard" | "developer-api";
  requestId: string;
  privileges: {
    manageServer: boolean;
    administrator: boolean;
    owner: boolean;
  };
}

export interface GuildAuthorization {
  guild: GuildSummary;
  manageServer: boolean;
  administrator: boolean;
}

export interface SessionStore {
  readonly mode: "memory" | "persistent" | "unavailable";
  create(session: Omit<SessionRecord, "idHash">): Promise<{ id: string; record: SessionRecord }>;
  get(id: string): Promise<SessionRecord | undefined>;
  save(record: SessionRecord): Promise<void>;
  delete(id: string): Promise<void>;
  cleanup?(now: number): Promise<void>;
}

export interface OAuthFlowStore {
  create(flow: Omit<OAuthFlow, "idHash">): Promise<string>;
  consume(id: string): Promise<OAuthFlow | undefined>;
}

export interface TokenVault {
  seal(tokens: SessionTokens): Promise<string>;
  open(value: string): Promise<SessionTokens>;
}

export interface DiscordOAuthClient {
  createAuthorizationUrl(input: { state: string; challenge: string; callbackUrl: string }): URL;
  exchangeCode(code: string, callbackUrl: string, verifier: string): Promise<SessionTokens>;
  refresh(tokens: SessionTokens): Promise<SessionTokens>;
  user(accessToken: string): Promise<SessionUser>;
}

export interface GuildAuthorizationProvider {
  readonly available: boolean;
  authorize(accessToken: string, guildId: string): Promise<GuildAuthorization | undefined>;
  guilds(accessToken: string): Promise<GuildSummary[]>;
}

export interface ApiKeyStore {
  readonly available: boolean;
  findByHash(hash: string): Promise<ApiKeyRecord | undefined>;
}

export interface SettingsService {
  readonly available: boolean;
  manifest(): {
    schemaVersion: 1;
    modules: {
      id: string;
      settings: { key: string; permission?: string; sensitive: boolean }[];
    }[];
  };
  read(context: TenantContext, key: string): Promise<SettingValueResponse>;
  update(
    context: TenantContext,
    key: string,
    input: SettingUpdateInput,
  ): Promise<SettingValueResponse>;
  audit(
    context: TenantContext,
    filter: { settingKey?: string; source?: string; cursor?: string; limit: number },
  ): Promise<readonly unknown[]>;
  undo(context: TenantContext, id: string, expectedCreatedAt: string): Promise<unknown>;
}

export interface TicketService {
  readonly available: boolean;
  list(
    context: TenantContext,
    filter: { cursor?: string; limit: number },
  ): Promise<TicketSummary[]>;
  get(context: TenantContext, ticketId: string): Promise<TicketDetail>;
  transcript(context: TenantContext, ticketId: string): Promise<TicketTranscript>;
  reply(context: TenantContext, ticketId: string, content: string): Promise<TicketDetail>;
  claim(context: TenantContext, ticketId: string): Promise<TicketDetail>;
  close(context: TenantContext, ticketId: string, reason?: string): Promise<TicketDetail>;
  reopen(context: TenantContext, ticketId: string): Promise<TicketDetail>;
}

export interface GiveawayService {
  readonly available: boolean;
  list(
    context: TenantContext,
    filter: { cursor?: string; limit: number },
  ): Promise<GiveawaySummary[]>;
  get(context: TenantContext, giveawayId: string): Promise<GiveawaySummary>;
  entries(
    context: TenantContext,
    giveawayId: string,
    filter: { cursor?: string; limit: number },
  ): Promise<GiveawayEntry[]>;
  create(context: TenantContext, input: GiveawayCreateInput): Promise<GiveawaySummary>;
  update(
    context: TenantContext,
    giveawayId: string,
    input: GiveawayUpdateInput,
  ): Promise<GiveawaySummary>;
  end(context: TenantContext, giveawayId: string): Promise<GiveawaySummary>;
  reroll(context: TenantContext, giveawayId: string): Promise<GiveawaySummary>;
  cancel(context: TenantContext, giveawayId: string): Promise<GiveawaySummary>;
}

export interface SetupService {
  readonly available: boolean;
  invitation(token: string, userId: string): Promise<SetupInvitation>;
}

export interface LeaderboardService {
  readonly available: boolean;
  page(
    guildId: string,
    limit: number,
  ): Promise<(Omit<PublicLeaderboard, "members"> & { members: LeaderboardEntry[] }) | undefined>;
}

export interface StatusService {
  snapshot(): Promise<StatusSnapshot>;
  ready(): Promise<HealthResponse>;
}

export interface ApiDependencies {
  botId: string;
  manifest: ManifestDocument;
  publicBaseUrl: string;
  webBaseUrl: string;
  allowedOrigins: readonly string[];
  operatorUserIds: ReadonlySet<string>;
  secureCookies: boolean;
  sessionIdleMs: number;
  sessionLifetimeMs: number;
  operatorMaxAgeMs: number;
  sessionStore: SessionStore;
  oauthFlowStore: OAuthFlowStore;
  tokenVault: TokenVault;
  oauth?: DiscordOAuthClient;
  guildAuthorizer: GuildAuthorizationProvider;
  apiKeys: ApiKeyStore;
  settings: SettingsService;
  tickets: TicketService;
  giveaways: GiveawayService;
  setup: SetupService;
  leaderboards: LeaderboardService;
  status: StatusService;
}

export interface RequestGuildParams {
  guildId: string;
}

export function tenantContext(request: FastifyRequest, botId: string): TenantContext {
  if (!request.principal) {
    throw new Error("A tenant context was requested without an authenticated principal.");
  }
  const params = request.params as Partial<RequestGuildParams>;
  if (!params.guildId) {
    throw new Error("A tenant context requires a guild id.");
  }
  if (request.principal.kind === "api-key") {
    return {
      botId,
      guildId: params.guildId,
      actor: { id: `api-key:${request.principal.key.id}`, kind: "api" },
      source: "developer-api",
      requestId: request.id,
      privileges: {
        manageServer: true,
        administrator: false,
        owner: false,
      },
    };
  }
  return {
    botId,
    guildId: params.guildId,
    actor: { id: request.principal.user.id, kind: "member" },
    source: "dashboard",
    requestId: request.id,
    privileges: {
      manageServer: request.guildAuthorization?.manageServer === true,
      administrator: request.guildAuthorization?.administrator === true,
      owner: request.guildAuthorization?.guild.owner === true,
    },
  };
}

declare module "fastify" {
  interface FastifyContextConfig {
    authorization?: AuthorizationPolicy;
    requiredScope?: string;
  }

  interface FastifyRequest {
    principal?: Principal;
    guildAuthorization?: GuildAuthorization;
  }
}
