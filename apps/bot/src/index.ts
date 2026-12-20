import pino from "pino";
import { Events } from "discord.js";

import { openBotiaManifests } from "@openbotia/catalog";
import { CommandRegistry, MetricsRegistry, SettingsRegistry } from "@openbotia/core";
import {
  createDatabase,
  IdentityRepository,
  PostgresSettingsStore,
  runMigrations,
} from "@openbotia/db";
import { DiscordRuntime } from "@openbotia/discord";
import { defaultTranslator } from "@openbotia/i18n";

import { loadBotConfig } from "./config.js";
import { startHealthServer } from "./health-server.js";

const config = loadBotConfig();
const logger = pino({
  level: config.LOG_LEVEL,
  redact: ["DISCORD_TOKEN", "DATABASE_URL"],
});
const connection = createDatabase(config.DATABASE_URL);
const metrics = new MetricsRegistry();
metrics.set("openbotia_database_ready", 0);
metrics.set("openbotia_gateway_ready", 0);
const health = {
  database: false,
  gateway: false,
  tokenConfigured: Boolean(config.DISCORD_TOKEN),
};
const server = startHealthServer(config.HEALTH_PORT, health, metrics);

await runMigrations(connection.pool);
health.database = true;
metrics.set("openbotia_database_ready", 1);
const identities = new IdentityRepository(connection.db);
const identity = await identities.ensureBot(config.DISCORD_APPLICATION_ID, config.BOT_NAME);
const manifests = openBotiaManifests;
const commands = new CommandRegistry().registerModules(manifests);
const settings = new SettingsRegistry({
  store: new PostgresSettingsStore(connection.db),
  onChanged: (key, target) => {
    logger.info({ key, botId: target.botId, guildId: target.guildId }, "Setting changed.");
  },
}).registerModules(manifests);

const runtime = new DiscordRuntime({
  commands,
  settings,
  translator: defaultTranslator,
  botId: identity.id,
  version: config.OPENBOTIA_VERSION,
  logger: {
    info: (message, context) => logger.info(context, message),
    warn: (message, context) => logger.warn(context, message),
    error: (message, context) => logger.error(context, message),
  },
  ...(config.DISCORD_TOKEN ? { token: config.DISCORD_TOKEN } : {}),
  registerCommands: config.REGISTER_SLASH_COMMANDS,
  metrics,
});

runtime.client.on(Events.GuildCreate, (guild) => {
  void identities.touchGuild(identity.id, guild.id).catch((error: unknown) => {
    logger.error(
      { guildId: guild.id, error: error instanceof Error ? error.message : String(error) },
      "Could not persist a joined guild.",
    );
  });
});
runtime.client.on(Events.GuildDelete, (guild) => {
  void identities.markGuildLeft(identity.id, guild.id).catch((error: unknown) => {
    logger.error(
      { guildId: guild.id, error: error instanceof Error ? error.message : String(error) },
      "Could not mark a guild as left.",
    );
  });
});

await runtime.start();
const healthPoll = setInterval(() => {
  health.gateway = runtime.isReady();
  metrics.set("openbotia_gateway_ready", Number(health.gateway));
}, 1_000);
healthPoll.unref();

let stopping = false;
async function stop(signal: string): Promise<void> {
  if (stopping) {
    return;
  }
  stopping = true;
  logger.info({ signal }, "Stopping bot worker.");
  clearInterval(healthPoll);
  await runtime.stop();
  await connection.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

process.once("SIGTERM", () => {
  void stop("SIGTERM");
});
process.once("SIGINT", () => {
  void stop("SIGINT");
});
