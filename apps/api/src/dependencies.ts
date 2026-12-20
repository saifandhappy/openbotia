import type { ManifestDocument } from "@openbotia/sdk";

import type { ApiDependencies } from "./domain.js";
import {
  UnavailableApiKeyStore,
  UnavailableGiveawayService,
  UnavailableLeaderboardService,
  UnavailableSettingsService,
  UnavailableSetupService,
  UnavailableTicketService,
} from "./services/contracts.js";
import { ProductionStatusService } from "./services/status.js";
import { UnavailableGuildAuthorizationProvider } from "./security/guilds.js";
import { UnavailableOAuthFlowStore, UnavailableSessionStore } from "./security/stores.js";
import { UnavailableTokenVault } from "./security/crypto.js";

export function createUnavailableDependencies(manifest: ManifestDocument): ApiDependencies {
  const settings = new UnavailableSettingsService();
  const tickets = new UnavailableTicketService();
  const giveaways = new UnavailableGiveawayService();
  const sessionStore = new UnavailableSessionStore();
  const guildAuthorizer = new UnavailableGuildAuthorizationProvider();
  const status = new ProductionStatusService({
    dependencies: { sessionStore, guildAuthorizer, settings, tickets, giveaways },
  });
  return {
    botId: "unconfigured",
    manifest,
    publicBaseUrl: "http://127.0.0.1:4000",
    webBaseUrl: "http://127.0.0.1:3000",
    allowedOrigins: ["http://127.0.0.1:3000"],
    operatorUserIds: new Set(),
    secureCookies: false,
    sessionIdleMs: 2 * 60 * 60_000,
    sessionLifetimeMs: 24 * 60 * 60_000,
    operatorMaxAgeMs: 15 * 60_000,
    sessionStore,
    oauthFlowStore: new UnavailableOAuthFlowStore(),
    tokenVault: new UnavailableTokenVault(),
    guildAuthorizer,
    apiKeys: new UnavailableApiKeyStore(),
    settings,
    tickets,
    giveaways,
    setup: new UnavailableSetupService(),
    leaderboards: new UnavailableLeaderboardService(),
    status,
  };
}
