import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";
import type { TextTranslator } from "@openbotia/core";

function text(key: string, fallback: string): { key: string; fallback: string } {
  return { key, fallback };
}

async function ping(context: CommandContext) {
  const translator = context.services["translator"] as TextTranslator | undefined;
  const latency = context.services["latency"];
  const template = "commands.info.ping.reply";
  const content = translator
    ? translator.translate(
        template,
        { latency: typeof latency === "number" ? latency : 0 },
        context.locale,
      )
    : `Pong. Gateway latency: ${typeof latency === "number" ? latency : 0} ms.`;

  return { content, ephemeral: context.transport === "slash" };
}

async function version(context: CommandContext) {
  const translator = context.services["translator"] as TextTranslator | undefined;
  const runningVersion = context.services["version"] ?? "0.0.1";
  const template = "commands.info.version.reply";
  const content = translator
    ? translator.translate(template, { version: runningVersion }, context.locale)
    : `OpenBotia ${String(runningVersion)} is running.`;

  return { content, ephemeral: context.transport === "slash" };
}

export const infoManifest: ModuleManifest = {
  id: "info",
  name: text("modules.info.name", "Information"),
  description: text("modules.info.description", "Bot health and information."),
  defaultEnabled: true,
  retention: {
    category: "module configuration",
    stores: "configuration",
    retention: "Retained with the server's configuration.",
  },
  commands: [
    {
      path: ["info", "ping"],
      aliases: ["ping"],
      summary: text("commands.info.ping.summary", "Check gateway latency."),
      description: text("commands.info.ping.description", "Checks that the bot is responding."),
      scope: "guild",
      cooldownMs: 3_000,
      examples: ["ping", "info ping"],
      handler: ping,
    },
    {
      path: ["info", "version"],
      aliases: ["version"],
      summary: text("commands.info.version.summary", "Show bot version."),
      description: text(
        "commands.info.version.description",
        "Shows the running OpenBotia version.",
      ),
      scope: "guild",
      cooldownMs: 3_000,
      examples: ["info version", "version"],
      handler: version,
    },
  ],
  settings: [
    {
      key: "info.prefix",
      type: "string",
      schema: z.string().trim().min(1).max(8),
      defaultValue: ",",
      label: text("settings.info.prefix.label", "Command prefix"),
      help: text("settings.info.prefix.help", "The prefix used before prefix commands."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "info.language",
      type: "choice",
      schema: z.enum(["en"]),
      defaultValue: "en",
      label: text("settings.info.language.label", "Server language"),
      help: text("settings.info.language.help", "The language used in replies."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "info.cooldown_ms",
      type: "number",
      schema: z.number().int().min(0).max(60_000),
      defaultValue: 1_000,
      label: text("settings.info.cooldown.label", "Default command cooldown"),
      help: text(
        "settings.info.cooldown.help",
        "The default cooldown between commands, in milliseconds.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  data: [
    {
      name: "info_settings",
      purpose: "Stores the server prefix, language, and command cooldown declarations.",
      retention: "30 days after the bot leaves the server.",
      scope: "guild",
      onGuildDelete: "delete",
      onUserDelete: "retain",
    },
  ],
  intents: ["guilds", "guild_messages", "message_content"],
  permissions: ["send_messages", "view_channel", "read_message_history"],
};
