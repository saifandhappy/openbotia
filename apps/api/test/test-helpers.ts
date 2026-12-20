import type {
  GiveawayService,
  GuildAuthorization,
  GuildAuthorizationProvider,
  ApiDependencies,
  ApiKeyRecord,
  ApiKeyStore,
  SettingsService,
  TicketService,
} from "../src/domain.js";
import { createUnavailableDependencies } from "../src/dependencies.js";
import type { AuditEntryView, SettingValueResponse } from "@openbotia/sdk";
import { serializeModuleManifests } from "@openbotia/web";
import { infoManifest } from "@openbotia/info";
import { AesGcmTokenVault, randomToken } from "../src/security/crypto.js";
import { MemorySessionStore } from "../src/security/stores.js";

export interface TestApi {
  dependencies: ApiDependencies;
  sessions: MemorySessionStore;
  vault: AesGcmTokenVault;
  settings: RecordingSettingsService;
  tickets: RecordingTicketService;
  giveaways: RecordingGiveawayService;
  guilds: RecordingGuildAuthorizer;
  keys: RecordingApiKeyStore;
  seedSession(): Promise<{ cookie: string; csrfToken: string }>;
}

export function createTestApi(): TestApi {
  const base = createUnavailableDependencies(serializeModuleManifests([infoManifest]));
  const sessions = new MemorySessionStore();
  const vault = new AesGcmTokenVault(
    Buffer.from("0123456789abcdef0123456789abcdef", "ascii").toString("base64url"),
  );
  const settings = new RecordingSettingsService();
  const tickets = new RecordingTicketService();
  const giveaways = new RecordingGiveawayService();
  const guilds = new RecordingGuildAuthorizer();
  const keys = new RecordingApiKeyStore();
  const dependencies: ApiDependencies = {
    ...base,
    secureCookies: true,
    sessionStore: sessions,
    tokenVault: vault,
    guildAuthorizer: guilds,
    apiKeys: keys,
    settings,
    tickets,
    giveaways,
  };
  return {
    dependencies,
    sessions,
    vault,
    settings,
    tickets,
    giveaways,
    guilds,
    keys,
    async seedSession() {
      const tokens = {
        accessToken: `access-${randomToken()}`,
        refreshToken: `refresh-${randomToken()}`,
        expiresAt: Date.now() + 60 * 60_000,
      };
      const result = await sessions.create({
        user: { id: "42", username: "admin", displayName: "Admin" },
        csrfToken: randomToken(),
        encryptedTokens: await vault.seal(tokens),
        createdAt: Date.now(),
        expiresAt: Date.now() + 60 * 60_000,
        lastSeenAt: Date.now(),
        lastAuthenticatedAt: Date.now(),
        operator: false,
      });
      return {
        cookie: `__Host-openbotia_session=${result.id}`,
        csrfToken: result.record.csrfToken,
      };
    },
  };
}

export class RecordingSettingsService implements SettingsService {
  readonly available = true;
  reads = 0;
  writes = 0;

  manifest() {
    return {
      schemaVersion: 1 as const,
      modules: [
        {
          id: "info",
          settings: [
            { key: "info.prefix", permission: "manage_server", sensitive: false },
            { key: "info.secret", permission: "owner", sensitive: true },
          ],
        },
      ],
    };
  }

  async read(): Promise<SettingValueResponse> {
    this.reads += 1;
    return {
      key: "info.prefix",
      value: ",",
      sensitive: false,
      source: "default",
      version: "v1",
    };
  }

  async update(_context: unknown, key: string): Promise<SettingValueResponse> {
    this.writes += 1;
    return { key, value: "!", sensitive: false, source: "stored", version: "v2" };
  }

  async audit(): Promise<readonly AuditEntryView[]> {
    return [];
  }

  async undo(): Promise<AuditEntryView> {
    return {
      id: "audit-1",
      guildId: "123456789012345678",
      settingKey: "info.prefix",
      oldValue: ",",
      newValue: "!",
      actor: { id: "42", kind: "member" },
      source: "dashboard",
      createdAt: new Date().toISOString(),
    };
  }
}

export class RecordingTicketService implements TicketService {
  readonly available = true;
  calls = 0;

  async list() {
    this.calls += 1;
    return [];
  }
  async get() {
    this.calls += 1;
    return ticket();
  }
  async transcript() {
    this.calls += 1;
    return {
      ticketId: "ticket-1",
      guildId: "123456789012345678",
      messages: [],
      generatedAt: new Date().toISOString(),
    };
  }
  async reply() {
    this.calls += 1;
    return ticket();
  }
  async claim() {
    this.calls += 1;
    return ticket();
  }
  async close() {
    this.calls += 1;
    return ticket();
  }
  async reopen() {
    this.calls += 1;
    return ticket();
  }
}

export class RecordingGiveawayService implements GiveawayService {
  readonly available = true;
  calls = 0;

  async list() {
    this.calls += 1;
    return [];
  }
  async get() {
    this.calls += 1;
    return giveaway();
  }
  async entries() {
    this.calls += 1;
    return [];
  }
  async create() {
    this.calls += 1;
    return giveaway();
  }
  async update() {
    this.calls += 1;
    return giveaway();
  }
  async end() {
    this.calls += 1;
    return giveaway();
  }
  async reroll() {
    this.calls += 1;
    return giveaway();
  }
  async cancel() {
    this.calls += 1;
    return giveaway();
  }
}

export class RecordingGuildAuthorizer implements GuildAuthorizationProvider {
  readonly available = true;
  readonly authorizations: string[] = [];
  allowedGuildIds = new Set(["123456789012345678"]);

  async authorize(_accessToken: string, guildId: string): Promise<GuildAuthorization | undefined> {
    this.authorizations.push(guildId);
    if (!this.allowedGuildIds.has(guildId)) {
      return undefined;
    }
    return {
      guild: {
        id: guildId,
        name: "Test server",
        owner: true,
        permissions: ["manage_server", "administrator"],
      },
      manageServer: true,
      administrator: true,
    };
  }

  async guilds() {
    return [...this.allowedGuildIds].map((id) => ({
      id,
      name: "Test server",
      owner: true,
      permissions: ["manage_server", "administrator"],
    }));
  }
}

export class RecordingApiKeyStore implements ApiKeyStore {
  readonly available = true;
  private readonly records = new Map<string, ApiKeyRecord>();

  set(token: string, record: ApiKeyRecord): void {
    this.records.set(hash(token), record);
  }

  async findByHash(hashValue: string): Promise<ApiKeyRecord | undefined> {
    return this.records.get(hashValue);
  }
}

function hash(value: string): string {
  const { createHash } = crypto;
  return createHash("sha256").update(value).digest("base64url");
}

import crypto from "node:crypto";

function ticket() {
  return {
    id: "ticket-1",
    guildId: "123456789012345678",
    state: "open" as const,
    subject: "Help",
    openerId: "42",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    transcriptAvailable: false,
  };
}

function giveaway() {
  return {
    id: "giveaway-1",
    guildId: "123456789012345678",
    state: "open" as const,
    prize: "Prize",
    endsAt: new Date(Date.now() + 60_000).toISOString(),
    winnerCount: 1,
    entryCount: 0,
  };
}
