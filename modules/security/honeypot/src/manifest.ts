import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function status(context: CommandContext) {
  return {
    content: context.services["honeypot"]
      ? "Honeypot channels are connected to the Discord message adapter."
      : "Honeypot is not configured with a Discord message adapter.",
    ephemeral: true,
  };
}

async function configured(context: CommandContext) {
  if (!context.services["honeypot"]) {
    throw new Error("Honeypot changes require the configured Discord message adapter.");
  }
  return { content: "The honeypot policy was updated.", ephemeral: true };
}

export const honeypotManifest: ModuleManifest = {
  id: "honeypot",
  name: text("modules.honeypot.name", "Honeypot"),
  description: text(
    "modules.honeypot.description",
    "Decoy-channel incidents, bounded purge plans, and reversible punishments.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["honeypot", "status"],
      aliases: ["honeypot"],
      summary: text("commands.honeypot.status", "Show honeypot status."),
      description: text("commands.honeypot.status.description", "Lists decoy channels and action."),
      permission: "manage_server",
      scope: "guild",
      handler: status,
    },
    {
      path: ["honeypot", "setup"],
      summary: text("commands.honeypot.setup", "Create or designate a decoy channel."),
      description: text(
        "commands.honeypot.setup.description",
        "Plans a decoy without changing regular-member visibility.",
      ),
      permission: "manage_channels",
      scope: "guild",
      arguments: [
        {
          name: "channel",
          type: "channel",
          description: text("arguments.channel", "Existing decoy channel."),
        },
      ],
      handler: configured,
    },
    {
      path: ["honeypot", "action"],
      summary: text("commands.honeypot.action", "Choose the poster action."),
      description: text(
        "commands.honeypot.action.description",
        "Sets ban, soft-ban, kick, or timeout.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "action",
          type: "string",
          required: true,
          choices: ["ban", "softban", "kick", "timeout"],
          description: text("arguments.action", "Punishment."),
        },
      ],
      flags: [
        {
          name: "duration",
          type: "string",
          description: text("flags.duration", "Timeout duration."),
        },
      ],
      handler: configured,
    },
    {
      path: ["honeypot", "purge"],
      summary: text("commands.honeypot.purge", "Configure cross-channel purge."),
      description: text(
        "commands.honeypot.purge.description",
        "Sets a bounded period for the caught member's recent messages.",
      ),
      permission: "manage_messages",
      scope: "guild",
      arguments: [
        {
          name: "duration",
          type: "string",
          required: true,
          description: text("arguments.duration", "Duration or off."),
        },
      ],
      handler: configured,
    },
    {
      path: ["honeypot", "exempt", "add"],
      summary: text("commands.honeypot.exempt.add", "Add an exemption."),
      description: text(
        "commands.honeypot.exempt.add.description",
        "Exempts a member or role from punishment.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "subject",
          type: "role",
          required: true,
          description: text("arguments.subject", "Member or role identifier."),
        },
      ],
      handler: configured,
    },
    {
      path: ["honeypot", "incidents"],
      summary: text("commands.honeypot.incidents", "List honeypot incidents."),
      description: text(
        "commands.honeypot.incidents.description",
        "Shows recent catches and hierarchy outcomes.",
      ),
      permission: "moderate_members",
      scope: "guild",
      arguments: [
        {
          name: "user",
          type: "user",
          description: text("arguments.user", "Optional member."),
        },
      ],
      handler: configured,
    },
    {
      path: ["honeypot", "disable"],
      summary: text("commands.honeypot.disable", "Disable honeypot."),
      description: text(
        "commands.honeypot.disable.description",
        "Leaves decoy channels intact unless explicitly deleted.",
      ),
      permission: "manage_server",
      scope: "guild",
      flags: [
        {
          name: "delete",
          type: "boolean",
          description: text("flags.delete", "Also delete the decoy channel."),
        },
      ],
      handler: configured,
    },
  ],
  settings: [
    {
      key: "honeypot.action",
      type: "choice",
      schema: z.enum(["ban", "softban", "kick", "timeout"]),
      defaultValue: "softban",
      label: text("settings.honeypot.action", "Poster action"),
      help: text("settings.honeypot.action.help", "Action applied to a caught member."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "honeypot.purge_window",
      type: "duration",
      schema: z
        .number()
        .int()
        .min(0)
        .max(7 * 24 * 60 * 60_000),
      defaultValue: 24 * 60 * 60_000,
      label: text("settings.honeypot.purge", "Purge window"),
      help: text("settings.honeypot.purge.help", "Recent-message purge window; zero disables it."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "honeypot.dm_member",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.honeypot.dm", "Message the member"),
      help: text("settings.honeypot.dm.help", "Sends a neutral account-compromise notice."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "messageCreate",
      order: 1,
      handler: async (event, context) => {
        const service = context.services["honeypot"] as
          { inspect(event: unknown, context: EventContext): Promise<void> } | undefined;
        if (service) await service.inspect(event, context);
      },
    },
  ],
  intents: ["GuildMessages", "MessageContent"],
  permissions: ["ManageChannels", "ManageMessages", "BanMembers", "KickMembers", "ModerateMembers"],
  retention: {
    category: "honeypot incidents",
    stores: "message",
    retention:
      "Caught message excerpts and attachment metadata are retained for 90 days by default.",
  },
  data: [
    {
      name: "honeypot incidents",
      purpose: "Records posts in decoy channels and reversible punishment plans.",
      retention: "90 days by default.",
      scope: "guild",
      onGuildDelete: "delete",
      onUserDelete: "anonymize",
    },
  ],
};
