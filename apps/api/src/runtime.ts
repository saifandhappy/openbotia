import { SettingsRegistry } from "@openbotia/core";
import { openBotiaManifests } from "@openbotia/catalog";
import {
  createDatabase,
  IdentityRepository,
  PostgresSettingsStore,
  runMigrations,
} from "@openbotia/db";
import { serializeModuleManifests } from "@openbotia/web";

import type { ApiConfig } from "./config.js";
import type { ApiDependencies, SessionStore } from "./domain.js";
import {
  UnavailableApiKeyStore,
  UnavailableGiveawayService,
  UnavailableLeaderboardService,
  UnavailableSettingsService,
  UnavailableSetupService,
  UnavailableTicketService,
} from "./services/contracts.js";
import { CoreSettingsService } from "./services/core-settings.js";
import { ProductionStatusService } from "./services/status.js";
import { AesGcmTokenVault, UnavailableTokenVault } from "./security/crypto.js";
import {
  DiscordGuildAuthorizationProvider,
  UnavailableGuildAuthorizationProvider,
} from "./security/guilds.js";
import { DiscordHttpOAuthClient } from "./security/oauth.js";
import {
  MemoryOAuthFlowStore,
  MemorySessionStore,
  UnavailableOAuthFlowStore,
  UnavailableSessionStore,
} from "./security/stores.js";

export interface RuntimeDependencies {
  dependencies: ApiDependencies;
  close(): Promise<void>;
}

export async function createRuntimeDependencies(config: ApiConfig): Promise<RuntimeDependencies> {
  const manifests = openBotiaManifests;
  const manifest = serializeModuleManifests(manifests);
  let close: () => Promise<void> = async () => undefined;
  let botId = "unconfigured";
  let databaseCheck: (() => Promise<boolean>) | undefined;
  let settings: ApiDependencies["settings"] = new UnavailableSettingsService();

  if (config.DATABASE_URL) {
    if (!config.DISCORD_APPLICATION_ID) {
      throw new Error("DISCORD_APPLICATION_ID is required when DATABASE_URL is configured.");
    }
    const connection = createDatabase(config.DATABASE_URL);
    close = () => connection.close();
    try {
      await runMigrations(connection.pool);
      const identity = await new IdentityRepository(connection.db).ensureBot(
        config.DISCORD_APPLICATION_ID,
        "OpenBotia",
      );
      botId = identity.id;
      const registry = new SettingsRegistry({
        store: new PostgresSettingsStore(connection.db),
      }).registerModules(manifests);
      settings = new CoreSettingsService(registry, manifest);
      databaseCheck = async () => {
        await connection.pool.query("select 1");
        return true;
      };
    } catch (error) {
      await close();
      throw error;
    }
  }

  const sessionStore: SessionStore =
    config.SESSION_STORE === "memory" ? new MemorySessionStore() : new UnavailableSessionStore();
  const oauth =
    config.DISCORD_CLIENT_ID && config.DISCORD_CLIENT_SECRET
      ? new DiscordHttpOAuthClient({
          clientId: config.DISCORD_CLIENT_ID,
          clientSecret: config.DISCORD_CLIENT_SECRET,
        })
      : undefined;
  const tokenVault = config.TOKEN_VAULT_KEY
    ? new AesGcmTokenVault(config.TOKEN_VAULT_KEY)
    : new UnavailableTokenVault();
  if (oauth && !config.TOKEN_VAULT_KEY) {
    throw new Error("TOKEN_VAULT_KEY is required when Discord OAuth is configured.");
  }
  const guildAuthorizer = oauth
    ? new DiscordGuildAuthorizationProvider()
    : new UnavailableGuildAuthorizationProvider();
  const tickets = new UnavailableTicketService();
  const giveaways = new UnavailableGiveawayService();
  const status = new ProductionStatusService({
    dependencies: { sessionStore, guildAuthorizer, settings, tickets, giveaways },
    ...(databaseCheck !== undefined ? { databaseCheck } : {}),
  });

  return {
    close,
    dependencies: {
      botId,
      manifest,
      publicBaseUrl: config.PUBLIC_BASE_URL,
      webBaseUrl: config.WEB_BASE_URL,
      allowedOrigins: config.allowedOrigins,
      operatorUserIds: config.operatorUserIds,
      secureCookies: config.secureCookies,
      sessionIdleMs: config.SESSION_IDLE_SECONDS * 1_000,
      sessionLifetimeMs: config.SESSION_LIFETIME_SECONDS * 1_000,
      operatorMaxAgeMs: config.OPERATOR_MAX_AGE_SECONDS * 1_000,
      sessionStore,
      oauthFlowStore:
        sessionStore.mode === "memory"
          ? new MemoryOAuthFlowStore()
          : new UnavailableOAuthFlowStore(),
      tokenVault,
      ...(oauth !== undefined ? { oauth } : {}),
      guildAuthorizer,
      apiKeys: new UnavailableApiKeyStore(),
      settings,
      tickets,
      giveaways,
      setup: new UnavailableSetupService(),
      leaderboards: new UnavailableLeaderboardService(),
      status,
    },
  };
}
