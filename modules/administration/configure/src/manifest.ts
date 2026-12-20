import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { ConfigureService } from "./service.js";
import type { ConfigureInteraction } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const CONFIGURE_SERVICE = "configure.service";

function service(context: CommandContext | EventContext): ConfigureService {
  const value = context.services[CONFIGURE_SERVICE];
  if (!(value instanceof ConfigureService)) {
    throw new Error("The configure service is not available.");
  }
  return value;
}

function target(context: CommandContext) {
  if (!context.guildId) {
    throw new Error("This command is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

async function browse(context: CommandContext) {
  const features = await service(context).listFeatures(target(context));
  const query = typeof context.args["search"] === "string" ? context.args["search"] : undefined;
  const content =
    query !== undefined
      ? (await service(context).search(target(context), query))
          .map((match) => `${match.label} — \`${match.key}\``)
          .join("\n")
      : features
          .map(
            (feature) =>
              `${feature.enabled ? "✅" : "⏸️"} **${feature.name}** — ${feature.description}`,
          )
          .join("\n");
  return { content: content || "No matching settings were found.", ephemeral: true };
}

async function open(context: CommandContext) {
  const moduleId = String(context.args["feature"] ?? "").trim();
  const section = typeof context.args["section"] === "string" ? context.args["section"] : undefined;
  const card = service(context).open(target(context), context.actorId, moduleId, section);
  const values = await service(context).values(card.id, context.actorId);
  return {
    content: [
      `Configure **${moduleId}** (card \`${card.id}\`)`,
      ...values.map((setting) => `- ${setting.label}: \`${String(setting.value)}\``),
    ].join("\n"),
    ephemeral: true,
  };
}

async function moduleState(context: CommandContext, enabled: boolean) {
  const moduleId = String(context.args["feature"] ?? "").trim();
  await service(context).setModuleEnabled(target(context), context.actorId, moduleId, enabled);
  return {
    content: `${moduleId} is now ${enabled ? "enabled" : "disabled"}.`,
    ephemeral: true,
  };
}

export const configureManifest: ModuleManifest = {
  id: "configure",
  name: text("modules.configure.name", "Configure panel"),
  description: text(
    "modules.configure.description",
    "Generated server settings cards and module controls.",
  ),
  defaultEnabled: true,
  commands: [
    {
      path: ["configure", "browse"],
      aliases: ["configure"],
      summary: text("commands.configure.summary", "Browse configurable modules."),
      description: text("commands.configure.description", "Lists modules or searches settings."),
      arguments: [
        {
          name: "search",
          description: text("commands.configure.search", "Text to find in setting names."),
          type: "string",
          maxLength: 80,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: browse,
    },
    {
      path: ["configure", "open"],
      aliases: ["config"],
      summary: text("commands.config.summary", "Open a feature settings card."),
      description: text("commands.config.description", "Opens an owner-locked settings card."),
      arguments: [
        {
          name: "feature",
          description: text("commands.config.feature", "Module to configure."),
          type: "string",
          required: true,
        },
        {
          name: "section",
          description: text("commands.config.section", "Optional setting section."),
          type: "string",
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: open,
    },
    {
      path: ["module", "list"],
      summary: text("commands.module.list.summary", "List module states."),
      description: text("commands.module.list.description", "Lists enabled and disabled modules."),
      permission: "manage_server",
      scope: "guild",
      handler: browse,
    },
    {
      path: ["module", "enable"],
      summary: text("commands.module.enable.summary", "Enable a module."),
      description: text(
        "commands.module.enable.description",
        "Enables one module for this server.",
      ),
      arguments: [
        {
          name: "feature",
          description: text("commands.module.feature", "Module name."),
          type: "string",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: (context) => moduleState(context, true),
    },
    {
      path: ["module", "disable"],
      summary: text("commands.module.disable.summary", "Disable a module."),
      description: text(
        "commands.module.disable.description",
        "Disables one module for this server.",
      ),
      arguments: [
        {
          name: "feature",
          description: text("commands.module.feature", "Module name."),
          type: "string",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: (context) => moduleState(context, false),
    },
  ],
  settings: [
    {
      key: "configure.card_expiry_minutes",
      type: "number",
      schema: z.number().int().min(1).max(60),
      defaultValue: 15,
      label: text("settings.configure.expiry.label", "Card expiry"),
      help: text("settings.configure.expiry.help", "Minutes until inactive controls expire."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "configure.max_settings_per_page",
      type: "number",
      schema: z.number().int().min(2).max(12),
      defaultValue: 6,
      label: text("settings.configure.page.label", "Settings per card page"),
      help: text("settings.configure.page.help", "Maximum settings shown on one card page."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "interaction.create",
      order: 900,
      handler: async (event, context) => {
        const interaction = event as ConfigureInteraction & { botId?: string; guildId?: string };
        const botId = interaction.botId ?? context.botId;
        const guildId = interaction.guildId ?? context.guildId;
        if (!guildId || !interaction.customId || !interaction.actorId) {
          return;
        }
        await service(context).handleInteraction({ botId, guildId }, interaction);
      },
    },
  ],
  intents: ["Guilds"],
  permissions: [],
  retention: {
    category: "module configuration",
    stores: "configuration",
    retention: "Settings follow the server retention policy; cards are in-memory and expire.",
  },
};
