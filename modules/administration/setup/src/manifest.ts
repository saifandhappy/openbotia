import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { SetupService } from "./service.js";
import type { SetupPreset } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const SETUP_SERVICE = "setup.service";

function service(context: CommandContext | EventContext): SetupService {
  const value = context.services[SETUP_SERVICE];
  if (!(value instanceof SetupService)) {
    throw new Error("The setup service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const setupManifest: ModuleManifest = {
  id: "setup",
  name: text("modules.setup.name", "Setup and onboarding"),
  description: text(
    "modules.setup.description",
    "Two-phase guided server setup with audited presets and guarded undo.",
  ),
  defaultEnabled: true,
  commands: [
    {
      path: ["setup", "start"],
      aliases: ["setup"],
      summary: text("commands.setup.start.summary", "Plan guided server setup."),
      description: text(
        "commands.setup.start.description",
        "Shows a plan without creating anything yet.",
      ),
      arguments: [
        {
          name: "preset",
          description: text("commands.setup.preset", "Setup preset."),
          type: "string",
          choices: ["community", "gaming", "support", "minimal"],
        },
      ],
      permission: "administrator",
      scope: "guild",
      handler: async (context) => {
        const run = await service(context).begin(
          target(context),
          context.actorId,
          String(context.args["preset"] ?? "community") as SetupPreset,
        );
        return {
          content: [
            `Setup plan \`${run.id}\` is ready.`,
            `Settings: ${run.plannedSettings.length}`,
            `Resources: ${run.plannedResources.map((resource) => resource.name).join(", ") || "none"}`,
            "Nothing has been created. Confirm this plan with `/setup confirm`.",
          ].join("\n"),
          ephemeral: true,
        };
      },
    },
    {
      path: ["setup", "moderation"],
      summary: text("commands.setup.moderation.summary", "Plan moderation resources."),
      description: text(
        "commands.setup.moderation.description",
        "Plans only staff roles and channels.",
      ),
      permission: "administrator",
      scope: "guild",
      handler: async (context) => {
        const run = await service(context).begin(target(context), context.actorId, "moderation");
        return {
          content: `Moderation setup plan \`${run.id}\` is ready with ${run.plannedResources.length} resources.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["setup", "confirm"],
      summary: text("commands.setup.confirm.summary", "Apply a setup plan."),
      description: text(
        "commands.setup.confirm.description",
        "Creates or reuses planned resources and writes settings.",
      ),
      arguments: [
        {
          name: "plan",
          description: text("commands.setup.plan", "Setup plan id."),
          type: "string",
          required: true,
        },
      ],
      permission: "administrator",
      scope: "guild",
      handler: async (context) => {
        const run = await service(context).confirm(
          target(context),
          String(context.args["plan"] ?? ""),
          context.actorId,
        );
        return {
          content: `Setup ${run.status}. ${run.resources.length} resources were created or reused.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["setup", "status"],
      summary: text("commands.setup.status.summary", "Show setup status."),
      description: text("commands.setup.status.description", "Shows the latest plan and result."),
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const run = await service(context).status(target(context));
        return {
          content: run
            ? `Latest setup \`${run.id}\`: **${run.status}** (${run.resources.length} resources${run.error ? `, ${run.error}` : ""}).`
            : "Setup has not run yet.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["setup", "undo"],
      summary: text("commands.setup.undo.summary", "Undo the last setup."),
      description: text(
        "commands.setup.undo.description",
        "Deletes only unchanged resources created by setup.",
      ),
      arguments: [
        {
          name: "plan",
          description: text("commands.setup.plan", "Setup plan id."),
          type: "string",
          required: true,
        },
      ],
      permission: "administrator",
      scope: "guild",
      handler: async (context) => {
        const result = await service(context).undo(
          target(context),
          String(context.args["plan"] ?? ""),
          context.actorId,
        );
        return {
          content: `Setup undo removed ${result.removed} unchanged resources and skipped ${result.skipped}.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["permissions", "check"],
      summary: text("commands.permissions.check.summary", "Check enabled-module permissions."),
      description: text(
        "commands.permissions.check.description",
        "Lists missing permissions per module.",
      ),
      arguments: [
        {
          name: "modules",
          description: text("commands.permissions.modules", "Comma-separated module ids."),
          type: "string",
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const modules = String(context.args["modules"] ?? "")
          .split(",")
          .map((module) => module.trim())
          .filter(Boolean);
        const missing = await service(context).permissions(target(context), modules);
        return {
          content: missing.length
            ? `Missing permissions:\n${missing.map((item) => `- ${item}`).join("\n")}`
            : "No permission gaps were found.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["prefix", "show"],
      aliases: ["prefix"],
      summary: text("commands.prefix.show.summary", "Show the server prefix."),
      description: text(
        "commands.prefix.show.description",
        "Shows the command prefix for this server.",
      ),
      scope: "guild",
      handler: async () => {
        return { content: "The default server prefix is `,`.", ephemeral: true };
      },
    },
    {
      path: ["prefix", "set"],
      summary: text("commands.prefix.set.summary", "Change the prefix."),
      description: text(
        "commands.prefix.set.description",
        "Writes the prefix through the settings registry.",
      ),
      arguments: [
        {
          name: "symbol",
          description: text("commands.prefix.symbol", "One to five non-space characters."),
          type: "string",
          required: true,
          minLength: 1,
          maxLength: 5,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const symbol = String(context.args["symbol"] ?? "");
        if (/\s/u.test(symbol) || symbol.length < 1 || symbol.length > 5) {
          throw new Error("A prefix must contain 1 to 5 characters and no spaces.");
        }
        return {
          content: `Prefix \`${symbol}\` validated; the runtime must route the write through the shared settings adapter.`,
          ephemeral: true,
        };
      },
    },
  ],
  settings: [
    {
      key: "setup.greeting_on_join",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.setup.greeting.label", "Post join greeting"),
      help: text(
        "settings.setup.greeting.help",
        "Posts a single quiet setup greeting when the bot joins.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "setup.owner_dm",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.setup.dm.label", "DM the server owner"),
      help: text("settings.setup.dm.help", "Offers the in-Discord setup flow to the owner."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "setup.dashboard_link_days",
      type: "number",
      schema: z.number().int().min(1).max(30),
      defaultValue: 7,
      label: text("settings.setup.link.label", "Setup-link lifetime"),
      help: text("settings.setup.link.help", "Days before a one-use web setup link expires."),
      scope: "guild",
      permission: "administrator",
    },
  ],
  events: [
    {
      name: "guild.join",
      order: 100,
      handler: async (_event, context) => {
        if (context.guildId) {
          await service(context).welcome({
            botId: context.botId,
            guildId: context.guildId,
          });
        }
      },
    },
  ],
  intents: ["Guilds", "GuildMembers"],
  permissions: ["ManageGuild", "ManageRoles", "ManageChannels", "SendMessages"],
  retention: {
    category: "onboarding audit",
    stores: "configuration",
    retention: "Plans and created-resource fingerprints follow server configuration retention.",
  },
};
