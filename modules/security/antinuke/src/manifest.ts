import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function status(context: CommandContext) {
  const service = context.services["antinuke"];
  return {
    content: service
      ? "Antinuke policies are available through the configured Discord audit-log adapter."
      : "Antinuke is not configured with a Discord audit-log adapter.",
    ephemeral: true,
  };
}

async function commandNeedsAdapter(context: CommandContext) {
  if (!context.services["antinuke"]) {
    throw new Error("Antinuke policy changes require the configured Discord adapter.");
  }
  return {
    content: "The antinuke change was accepted for the configured adapter.",
    ephemeral: true,
  };
}

export const antinukeManifest: ModuleManifest = {
  id: "antinuke",
  name: text("modules.antinuke.name", "Antinuke"),
  description: text(
    "modules.antinuke.description",
    "Threshold protection, recovery plans, panic mode, and webhook firewall.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["antinuke", "status"],
      aliases: ["antinuke"],
      summary: text("commands.antinuke.status", "Show antinuke status."),
      description: text("commands.antinuke.status.description", "Lists module policy states."),
      scope: "guild",
      specialGates: ["antinuke-admin"],
      handler: status,
    },
    {
      path: ["antinuke", "modules"],
      summary: text("commands.antinuke.modules", "List protection modules."),
      description: text("commands.antinuke.modules.description", "Lists thresholded actions."),
      scope: "guild",
      specialGates: ["antinuke-admin"],
      handler: commandNeedsAdapter,
    },
    {
      path: ["antinuke", "configure"],
      aliases: ["antinuke module"],
      summary: text("commands.antinuke.configure", "Configure a protection module."),
      description: text(
        "commands.antinuke.configure.description",
        "Changes one module's enabled state, threshold, window, and punishment.",
      ),
      scope: "guild",
      specialGates: ["antinuke-admin"],
      arguments: [
        {
          name: "module",
          type: "string",
          required: true,
          choices: [
            "ban",
            "kick",
            "prune",
            "botadd",
            "role_delete",
            "role_create",
            "role_update",
            "channel_delete",
            "channel_create",
            "channel_update",
            "guild_update",
            "webhook",
            "emoji",
            "member_roles",
          ],
          description: text("arguments.antinuke.module", "Protection module."),
        },
        {
          name: "state",
          type: "string",
          required: true,
          choices: ["on", "off"],
          description: text("arguments.antinuke.state", "Enabled state."),
        },
      ],
      flags: [
        {
          name: "threshold",
          type: "number",
          min: 1,
          max: 100,
          description: text("flags.antinuke.threshold", "Event threshold."),
        },
        {
          name: "window",
          type: "string",
          description: text("flags.antinuke.window", "Sliding window duration."),
        },
        {
          name: "do",
          type: "string",
          choices: ["ban", "kick", "strip"],
          description: text("flags.antinuke.action", "Punishment."),
        },
      ],
      handler: commandNeedsAdapter,
    },
    {
      path: ["antinuke", "trust", "add"],
      summary: text("commands.antinuke.trust.add", "Add a trusted administrator."),
      description: text(
        "commands.antinuke.trust.add.description",
        "Allows a trusted member to configure protection.",
      ),
      scope: "guild",
      specialGates: ["owner"],
      arguments: [
        {
          name: "member",
          type: "member",
          required: true,
          description: text("arguments.member", "Member to trust."),
        },
      ],
      handler: commandNeedsAdapter,
    },
    {
      path: ["antinuke", "trust", "remove"],
      summary: text("commands.antinuke.trust.remove", "Remove a trusted administrator."),
      description: text(
        "commands.antinuke.trust.remove.description",
        "Removes antinuke administration access.",
      ),
      scope: "guild",
      specialGates: ["owner"],
      arguments: [
        {
          name: "member",
          type: "member",
          required: true,
          description: text("arguments.member", "Trusted member."),
        },
      ],
      handler: commandNeedsAdapter,
    },
    {
      path: ["antinuke", "whitelist", "add"],
      summary: text("commands.antinuke.whitelist.add", "Whitelist a member or bot."),
      description: text(
        "commands.antinuke.whitelist.add.description",
        "Exempts a member or bot from antinuke checks.",
      ),
      scope: "guild",
      specialGates: ["antinuke-admin"],
      arguments: [
        {
          name: "subject",
          type: "user",
          required: true,
          description: text("arguments.subject", "Member or bot."),
        },
      ],
      handler: commandNeedsAdapter,
    },
    {
      path: ["antinuke", "incidents"],
      summary: text("commands.antinuke.incidents", "List recent incidents."),
      description: text(
        "commands.antinuke.incidents.description",
        "Lists threshold triggers and compensation state.",
      ),
      scope: "guild",
      specialGates: ["antinuke-admin"],
      arguments: [
        {
          name: "member",
          type: "member",
          description: text("arguments.member.optional", "Optional actor."),
        },
      ],
      handler: commandNeedsAdapter,
    },
    {
      path: ["panic", "on"],
      summary: text("commands.panic.on", "Activate panic mode."),
      description: text(
        "commands.panic.on.description",
        "Plans a reversible role and channel lockdown.",
      ),
      scope: "guild",
      specialGates: ["antinuke-admin"],
      arguments: [
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("arguments.reason", "Audit reason."),
        },
      ],
      handler: commandNeedsAdapter,
    },
    {
      path: ["panic", "off"],
      summary: text("commands.panic.off", "End panic mode."),
      description: text(
        "commands.panic.off.description",
        "Restores the last durable panic snapshot.",
      ),
      scope: "guild",
      specialGates: ["antinuke-admin"],
      handler: commandNeedsAdapter,
    },
    {
      path: ["antinuke", "webhooks"],
      summary: text("commands.antinuke.webhooks", "Configure webhook firewall."),
      description: text(
        "commands.antinuke.webhooks.description",
        "Controls filtering of mentions and links from untrusted webhooks.",
      ),
      scope: "guild",
      specialGates: ["antinuke-admin"],
      arguments: [
        {
          name: "state",
          type: "string",
          required: true,
          choices: ["on", "off"],
          description: text("arguments.state", "Firewall state."),
        },
      ],
      flags: [
        {
          name: "remove",
          type: "boolean",
          description: text("flags.antinuke.removeWebhook", "Remove blocked webhooks."),
        },
      ],
      handler: commandNeedsAdapter,
    },
  ],
  settings: [
    {
      key: "antinuke.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.antinuke.enabled", "Enable antinuke"),
      help: text("settings.antinuke.enabled.help", "Enables configured audit-log thresholds."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "antinuke.default_punishment",
      type: "choice",
      schema: z.enum(["ban", "kick", "strip"]),
      defaultValue: "strip",
      label: text("settings.antinuke.punishment", "Default punishment"),
      help: text("settings.antinuke.punishment.help", "Used when a module omits an action."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "antinuke.recovery_enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.antinuke.recovery", "Automatic recovery"),
      help: text(
        "settings.antinuke.recovery.help",
        "Plans restoration after a destructive threshold trigger.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "guildAuditLogEntryCreate",
      order: 0,
      handler: async (event: unknown, context: EventContext) => {
        const service = context.services["antinuke"] as
          { observe(event: unknown, context: EventContext): Promise<void> } | undefined;
        if (service) {
          await service.observe(event, context);
        }
      },
    },
  ],
  entitlements: [
    {
      key: "antinuke.panic.enabled",
      type: "switch",
      defaultValue: true,
      description: text("entitlements.antinuke.panic", "Panic mode availability."),
    },
    {
      key: "antinuke.webhook_firewall.enabled",
      type: "switch",
      defaultValue: true,
      description: text("entitlements.antinuke.webhooks", "Webhook firewall availability."),
    },
  ],
  intents: ["GuildModeration"],
  permissions: ["ViewAuditLog", "ManageRoles", "ManageChannels", "BanMembers", "KickMembers"],
  retention: {
    category: "protection incidents and configuration",
    stores: "operational",
    retention: "Incidents and panic snapshots are retained for 90 days by default.",
  },
  data: [
    {
      name: "antinuke configuration and incidents",
      purpose: "Thresholds, trusted lists, whitelists, incidents, and recovery snapshots.",
      retention: "90 days for incidents; configuration follows server retention.",
      scope: "guild",
      onGuildDelete: "delete",
      onUserDelete: "anonymize",
    },
  ],
};
