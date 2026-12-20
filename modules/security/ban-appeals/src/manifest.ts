import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function adapter(context: CommandContext) {
  if (!context.services["appeals"]) {
    throw new Error("Ban appeals require the configured review-channel and public-page adapters.");
  }
  return { content: "The appeal action was accepted.", ephemeral: true };
}

export const banAppealsManifest: ModuleManifest = {
  id: "ban-appeals",
  name: text("modules.appeals.name", "Ban appeals"),
  description: text(
    "modules.appeals.description",
    "Authenticated appeal forms, staff review, and bounded notifications.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["appeals", "setup"],
      summary: text("commands.appeals.setup", "Configure appeal review."),
      description: text(
        "commands.appeals.setup.description",
        "Chooses a review channel and starts the safe form setup.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: adapter,
    },
    {
      path: ["appeals", "enable"],
      summary: text("commands.appeals.enable", "Enable ban appeals."),
      description: text(
        "commands.appeals.enable.description",
        "Enables authenticated submissions.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: adapter,
    },
    {
      path: ["appeals", "channel"],
      summary: text("commands.appeals.channel", "Set the review channel."),
      description: text(
        "commands.appeals.channel.description",
        "Routes new appeals to a staff-only channel.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "channel",
          type: "channel",
          required: true,
          description: text("arguments.channel", "Review channel."),
        },
      ],
      handler: adapter,
    },
    {
      path: ["appeals", "list"],
      summary: text("commands.appeals.list", "List appeals."),
      description: text("commands.appeals.list.description", "Lists filtered appeal records."),
      permission: "ban_members",
      scope: "guild",
      arguments: [
        {
          name: "state",
          type: "string",
          choices: ["open", "accepted", "rejected"],
          description: text("arguments.state", "Review state."),
        },
      ],
      handler: adapter,
    },
    {
      path: ["appeals", "view"],
      summary: text("commands.appeals.view", "View one appeal."),
      description: text(
        "commands.appeals.view.description",
        "Shows the incident context and review history.",
      ),
      permission: "ban_members",
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("arguments.id", "Appeal id."),
        },
      ],
      handler: adapter,
    },
    {
      path: ["appeals", "accept"],
      summary: text("commands.appeals.accept", "Accept an appeal."),
      description: text(
        "commands.appeals.accept.description",
        "Plans unban, case update, and member notification.",
      ),
      permission: "ban_members",
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("arguments.id", "Appeal id."),
        },
        {
          name: "message",
          type: "string",
          rest: true,
          maxLength: 2_000,
          description: text("arguments.message", "Optional staff reply."),
        },
      ],
      handler: adapter,
    },
    {
      path: ["appeals", "reject"],
      summary: text("commands.appeals.reject", "Reject an appeal."),
      description: text(
        "commands.appeals.reject.description",
        "Records a decision and starts the cooldown.",
      ),
      permission: "ban_members",
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("arguments.id", "Appeal id."),
        },
        {
          name: "message",
          type: "string",
          rest: true,
          maxLength: 2_000,
          description: text("arguments.message", "Optional staff reply."),
        },
      ],
      handler: adapter,
    },
    {
      path: ["appeals", "reply"],
      summary: text("commands.appeals.reply", "Reply to an appeal."),
      description: text(
        "commands.appeals.reply.description",
        "Sends a bounded question to the authenticated appeal page.",
      ),
      permission: "ban_members",
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("arguments.id", "Appeal id."),
        },
        {
          name: "message",
          type: "string",
          required: true,
          rest: true,
          maxLength: 2_000,
          description: text("arguments.message", "Question."),
        },
      ],
      handler: adapter,
    },
  ],
  settings: [
    {
      key: "appeals.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.appeals.enabled", "Enable appeals"),
      help: text("settings.appeals.enabled.help", "Allows authenticated banned members to apply."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "appeals.wait_after_ban",
      type: "duration",
      schema: z
        .number()
        .int()
        .min(0)
        .max(365 * 24 * 60 * 60_000),
      defaultValue: 0,
      label: text("settings.appeals.wait", "Wait after ban"),
      help: text("settings.appeals.wait.help", "Delay before an appeal can be submitted."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "appeals.rejection_cooldown",
      type: "duration",
      schema: z
        .number()
        .int()
        .min(60_000)
        .max(365 * 24 * 60 * 60_000),
      defaultValue: 30 * 24 * 60 * 60_000,
      label: text("settings.appeals.cooldown", "Rejection cooldown"),
      help: text("settings.appeals.cooldown.help", "Wait before a new appeal after rejection."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "appeals.max_per_ban",
      type: "number",
      schema: z.number().int().min(1).max(20),
      defaultValue: 3,
      label: text("settings.appeals.limit", "Appeals per ban"),
      help: text("settings.appeals.limit.help", "Maximum submissions for one ban case."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  entitlements: [
    {
      key: "appeals.enabled",
      type: "switch",
      defaultValue: true,
      description: text("entitlements.appeals", "Ban appeal form availability."),
    },
  ],
  intents: ["GuildModeration"],
  permissions: ["BanMembers"],
  retention: {
    category: "ban appeals",
    stores: "operational",
    retention:
      "Appeal answers follow the server retention setting; decision records remain auditable.",
  },
  data: [
    {
      name: "appeal forms and decisions",
      purpose: "Authenticated answers, staff messages, identity, and moderation outcomes.",
      retention: "Answers until user erasure or server policy; decisions follow audit retention.",
      scope: "both",
      onGuildDelete: "delete",
      onUserDelete: "delete",
    },
  ],
};
