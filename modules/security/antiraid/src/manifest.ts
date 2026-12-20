import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function status(context: CommandContext) {
  return {
    content: context.services["antiraid"]
      ? "Antiraid checks are connected to the Discord join adapter."
      : "Antiraid is not configured with a Discord join adapter.",
    ephemeral: true,
  };
}

async function adapterCommand(context: CommandContext) {
  if (!context.services["antiraid"]) {
    throw new Error("This antiraid command requires the configured Discord join adapter.");
  }
  return { content: "The antiraid change was accepted.", ephemeral: true };
}

export const antiraidManifest: ModuleManifest = {
  id: "antiraid",
  name: text("modules.antiraid.name", "Antiraid"),
  description: text(
    "modules.antiraid.description",
    "Join-rate, account, bot, mention, username, and shutter protection.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["antiraid", "status"],
      aliases: ["antiraid"],
      summary: text("commands.antiraid.status", "Show antiraid status."),
      description: text(
        "commands.antiraid.status.description",
        "Lists active checks and raid state.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: status,
    },
    {
      path: ["antiraid", "massjoin"],
      summary: text("commands.antiraid.massjoin", "Configure mass-join protection."),
      description: text(
        "commands.antiraid.massjoin.description",
        "Sets a join threshold and optional raid action.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "state",
          type: "string",
          required: true,
          choices: ["on", "off"],
          description: text("arguments.state", "Check state."),
        },
      ],
      flags: [
        {
          name: "threshold",
          type: "number",
          min: 2,
          max: 100,
          description: text("flags.antiraid.threshold", "Join count."),
        },
        {
          name: "window",
          type: "number",
          min: 10,
          max: 600,
          description: text("flags.antiraid.window", "Window in seconds."),
        },
        {
          name: "do",
          type: "string",
          choices: ["kick", "ban", "timeout", "jail"],
          description: text("flags.antiraid.action", "Raid action."),
        },
        {
          name: "lock",
          type: "boolean",
          description: text("flags.antiraid.lock", "Lock channels while raided."),
        },
      ],
      handler: adapterCommand,
    },
    {
      path: ["antiraid", "age"],
      aliases: ["newaccounts"],
      summary: text("commands.antiraid.age", "Configure account-age protection."),
      description: text(
        "commands.antiraid.age.description",
        "Actions accounts younger than a configured number of days.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "state",
          type: "string",
          required: true,
          choices: ["on", "off"],
          description: text("arguments.state", "Check state."),
        },
      ],
      flags: [
        {
          name: "threshold",
          type: "number",
          min: 1,
          max: 365,
          description: text("flags.antiraid.age", "Account age in days."),
        },
      ],
      handler: adapterCommand,
    },
    {
      path: ["antiraid", "avatar"],
      summary: text("commands.antiraid.avatar", "Configure default-avatar protection."),
      description: text(
        "commands.antiraid.avatar.description",
        "Actions joins using Discord's default avatar.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "state",
          type: "string",
          required: true,
          choices: ["on", "off"],
          description: text("arguments.state", "Check state."),
        },
      ],
      handler: adapterCommand,
    },
    {
      path: ["antiraid", "username", "add"],
      summary: text("commands.antiraid.username.add", "Add a username pattern."),
      description: text(
        "commands.antiraid.username.add.description",
        "Stores a bounded literal or reviewed regular expression.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "pattern",
          type: "string",
          required: true,
          rest: true,
          description: text("arguments.pattern", "Name pattern."),
        },
      ],
      flags: [
        {
          name: "regex",
          type: "boolean",
          description: text("flags.antiraid.regex", "Treat the pattern as regex."),
        },
      ],
      handler: adapterCommand,
    },
    {
      path: ["antiraid", "whitelist", "add"],
      summary: text("commands.antiraid.whitelist.add", "Whitelist a future join."),
      description: text(
        "commands.antiraid.whitelist.add.description",
        "Exempts a known user from antiraid checks.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "user",
          type: "user",
          required: true,
          description: text("arguments.user", "User to exempt."),
        },
      ],
      handler: adapterCommand,
    },
    {
      path: ["antiraid", "state", "end"],
      summary: text("commands.antiraid.end", "End the current raid state."),
      description: text(
        "commands.antiraid.end.description",
        "Always available and restores changes from the raid snapshot.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: adapterCommand,
    },
    {
      path: ["antiraid", "shutters"],
      summary: text("commands.antiraid.shutters", "Configure raid shutters."),
      description: text(
        "commands.antiraid.shutters.description",
        "Pauses invites and DMs during an active raid.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "state",
          type: "string",
          required: true,
          choices: ["on", "off"],
          description: text("arguments.state", "Shutter state."),
        },
      ],
      flags: [
        {
          name: "verification",
          type: "boolean",
          description: text("flags.antiraid.verification", "Raise verification temporarily."),
        },
      ],
      handler: adapterCommand,
    },
  ],
  settings: [
    {
      key: "antiraid.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.antiraid.enabled", "Enable antiraid"),
      help: text("settings.antiraid.enabled.help", "Enables configured join checks."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "antiraid.mass_join_threshold",
      type: "number",
      schema: z.number().int().min(2).max(100),
      defaultValue: 10,
      label: text("settings.antiraid.massJoin", "Mass-join threshold"),
      help: text("settings.antiraid.massJoin.help", "Joins in the configured window."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "antiraid.quiet_minutes",
      type: "number",
      schema: z.number().int().min(1).max(120),
      defaultValue: 10,
      label: text("settings.antiraid.quiet", "Quiet period"),
      help: text("settings.antiraid.quiet.help", "Minutes before a raid state can end."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "guildMemberAdd",
      order: 0,
      handler: async (event, context) => {
        const service = context.services["antiraid"] as
          { inspect(event: unknown, context: EventContext): Promise<void> } | undefined;
        if (service) {
          await service.inspect(event, context);
        }
      },
    },
  ],
  entitlements: [
    {
      key: "antiraid.shutters.enabled",
      type: "switch",
      defaultValue: true,
      description: text("entitlements.antiraid.shutters", "Raid shutter availability."),
    },
  ],
  intents: ["GuildMembers"],
  permissions: ["KickMembers", "BanMembers", "ModerateMembers", "ManageGuild"],
  retention: {
    category: "raid events and checks",
    stores: "operational",
    retention: "Raid records and snapshots are retained for 90 days by default.",
  },
  data: [
    {
      name: "antiraid configuration and events",
      purpose: "Join rules, exemptions, patterns, raid state, and restore snapshots.",
      retention: "90 days for incidents; configuration follows server retention.",
      scope: "guild",
      onGuildDelete: "delete",
      onUserDelete: "anonymize",
    },
  ],
};
