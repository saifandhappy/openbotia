import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function configured(context: CommandContext) {
  if (!context.services["backups"]) {
    throw new Error("Backups require the configured object-storage and Discord adapters.");
  }
  return { content: "The backup request was queued as a resumable job.", ephemeral: true };
}

async function status(context: CommandContext) {
  return {
    content: context.services["backups"]
      ? "Server backups are configured."
      : "Server backups are not configured: object storage and restore jobs are required.",
    ephemeral: true,
  };
}

export const backupsManifest: ModuleManifest = {
  id: "backups",
  name: text("modules.backups.name", "Server backups"),
  description: text(
    "modules.backups.description",
    "Versioned structure/settings snapshots and plan-then-apply recovery.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["backup", "list"],
      aliases: ["backup"],
      summary: text("commands.backup.list", "List server snapshots."),
      description: text("commands.backup.list.description", "Lists retained backup metadata."),
      permission: "manage_server",
      scope: "guild",
      handler: status,
    },
    {
      path: ["backup", "create"],
      summary: text("commands.backup.create", "Create a snapshot."),
      description: text(
        "commands.backup.create.description",
        "Queues a bounded server structure and settings snapshot.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "name",
          type: "string",
          rest: true,
          maxLength: 100,
          description: text("arguments.name", "Snapshot label."),
        },
      ],
      handler: configured,
    },
    {
      path: ["backup", "info"],
      summary: text("commands.backup.info", "Show snapshot contents."),
      description: text("commands.backup.info.description", "Lists captured server sections."),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("arguments.id", "Snapshot id."),
        },
      ],
      handler: configured,
    },
    {
      path: ["backup", "diff"],
      summary: text("commands.backup.diff", "Preview differences from a snapshot."),
      description: text(
        "commands.backup.diff.description",
        "Compares saved structure with current Discord state.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("arguments.id", "Snapshot id."),
        },
      ],
      handler: configured,
    },
    {
      path: ["backup", "restore"],
      summary: text("commands.backup.restore", "Restore a snapshot."),
      description: text(
        "commands.backup.restore.description",
        "Builds a reversible plan; no state changes before confirmation.",
      ),
      specialGates: ["antinuke-admin"],
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("arguments.id", "Snapshot id."),
        },
      ],
      flags: [
        {
          name: "roles",
          type: "boolean",
          description: text("flags.backup.roles", "Restore roles."),
        },
        {
          name: "channels",
          type: "boolean",
          description: text("flags.backup.channels", "Restore channels."),
        },
        {
          name: "settings",
          type: "boolean",
          description: text("flags.backup.settings", "Restore bot settings."),
        },
        {
          name: "members",
          type: "boolean",
          description: text("flags.backup.members", "Restore member roles."),
        },
      ],
      handler: configured,
    },
    {
      path: ["backup", "delete"],
      summary: text("commands.backup.delete", "Delete an unlocked snapshot."),
      description: text(
        "commands.backup.delete.description",
        "Requires the exact archive deletion confirmation.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("arguments.id", "Snapshot id."),
        },
      ],
      handler: configured,
    },
    {
      path: ["backup", "schedule"],
      summary: text("commands.backup.schedule", "Schedule automatic snapshots."),
      description: text("commands.backup.schedule.description", "Selects daily, weekly, or off."),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "schedule",
          type: "string",
          required: true,
          choices: ["daily", "weekly", "off"],
          description: text("arguments.schedule", "Schedule."),
        },
      ],
      handler: configured,
    },
    {
      path: ["backup", "lock"],
      summary: text("commands.backup.lock", "Lock a snapshot."),
      description: text(
        "commands.backup.lock.description",
        "Protects the snapshot from automatic rotation.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("arguments.id", "Snapshot id."),
        },
      ],
      handler: configured,
    },
  ],
  settings: [
    {
      key: "backups.schedule",
      type: "choice",
      schema: z.enum(["off", "daily", "weekly"]),
      defaultValue: "off",
      label: text("settings.backups.schedule", "Automatic snapshot schedule"),
      help: text("settings.backups.schedule.help", "Creates scheduled server snapshots."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "backups.keep",
      type: "number",
      schema: z.number().int().min(1).max(100),
      defaultValue: 5,
      label: text("settings.backups.keep", "Automatic snapshots to keep"),
      help: text("settings.backups.keep.help", "Locked snapshots are never rotated."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "backups.include_member_roles",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.backups.members", "Include member roles"),
      help: text("settings.backups.members.help", "Stores role assignments in opted-in snapshots."),
      scope: "guild",
      permission: "administrator",
    },
  ],
  jobs: [
    {
      type: "backups.create",
      queue: "bulk",
      description: text("jobs.backups.create", "Capture a server snapshot."),
      maxAttempts: 5,
    },
    {
      type: "backups.restore",
      queue: "bulk",
      description: text("jobs.backups.restore", "Apply a confirmed restore plan."),
      maxAttempts: 5,
    },
  ],
  entitlements: [
    {
      key: "backups.max",
      type: "count",
      defaultValue: 10,
      description: text("entitlements.backups.max", "Retained snapshots per server."),
    },
  ],
  intents: ["Guilds", "GuildMembers", "GuildModeration", "GuildBans"],
  permissions: ["ManageGuild", "ManageRoles", "ManageChannels", "BanMembers"],
  retention: {
    category: "server structure snapshots",
    stores: "configuration",
    retention: "Until deleted, bounded by the configured snapshot limit.",
  },
  data: [
    {
      name: "server snapshots",
      purpose: "Structure, settings, optional member roles, and bans for recovery.",
      retention: "Until deletion and schedule rotation.",
      scope: "guild",
      onGuildDelete: "delete",
      onUserDelete: "anonymize",
    },
  ],
};
