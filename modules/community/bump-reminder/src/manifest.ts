import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { BumpReminderService, DEFAULT_BUMP_CONFIGURATION } from "./service.js";
import type { BumpMessageEvent } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const BUMP_REMINDER_SERVICE = "bump-reminder.service";

function service(context: CommandContext | EventContext): BumpReminderService {
  const value = context.services[BUMP_REMINDER_SERVICE];
  if (!(value instanceof BumpReminderService)) {
    throw new Error("The bump reminder service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const bumpReminderManifest: ModuleManifest = {
  id: "bump-reminder",
  name: text("modules.bump-reminder.name", "Bump reminder"),
  description: text(
    "modules.bump-reminder.description",
    "Tracks successful listing bumps and persistent reminder jobs.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["bumpreminder", "config"],
      summary: text("commands.bumpreminder.config.summary", "Show bump reminder state."),
      description: text(
        "commands.bumpreminder.config.description",
        "Shows the last bump and pending reminder.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const state = await service(context).state(target(context));
        return {
          content: state.lastBumpedAt
            ? `Last bumped by <@${state.lastBumperId}> at ${state.lastBumpedAt.toISOString()}. ${
                state.pendingRunAt
                  ? `Reminder: ${state.pendingRunAt.toISOString()}.`
                  : "No reminder is pending."
              }`
            : "No successful bump has been recorded.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["bumpreminder", "leaderboard"],
      summary: text("commands.bumpreminder.leaderboard.summary", "Show bump totals."),
      description: text(
        "commands.bumpreminder.leaderboard.description",
        "Ranks members by successful bumps.",
      ),
      scope: "guild",
      handler: async (context) => {
        const rows = await service(context).leaderboard(target(context));
        return {
          content:
            rows
              .map((row, index) => `${index + 1}. <@${row.memberId}> — ${row.count}`)
              .join("\n") || "Nobody has bumped successfully yet.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["bumpreminder", "test"],
      summary: text("commands.bumpreminder.test.summary", "Preview a bump message."),
      description: text(
        "commands.bumpreminder.test.description",
        "Shows the thank-you or reminder template.",
      ),
      arguments: [
        {
          name: "kind",
          description: text("commands.bumpreminder.kind", "Message to preview."),
          type: "string",
          required: true,
          choices: ["thankyou", "reminder"],
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        return {
          content: `Previewing the **${String(context.args["kind"])}** template requires the scripting renderer adapter at runtime.`,
          ephemeral: true,
        };
      },
    },
  ],
  settings: [
    {
      key: "bump-reminder.channel",
      type: "channel",
      schema: z.string().min(1).nullable(),
      defaultValue: null,
      label: text("settings.bump-reminder.channel.label", "Reminder channel"),
      help: text(
        "settings.bump-reminder.channel.help",
        "Overrides the channel where the bump happened.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "bump-reminder.ping_role",
      type: "role",
      schema: z.string().min(1).nullable(),
      defaultValue: null,
      label: text("settings.bump-reminder.role.label", "Reminder role"),
      help: text("settings.bump-reminder.role.help", "Role to mention when the wait is over."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "bump-reminder.auto_lock",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.bump-reminder.lock.label", "Lock the bump channel"),
      help: text("settings.bump-reminder.lock.help", "Locks during the wait and unlocks when due."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "bump-reminder.auto_clean",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.bump-reminder.clean.label", "Clean the bump channel"),
      help: text(
        "settings.bump-reminder.clean.help",
        "Deletes other messages after a successful bump.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "bump-reminder.thank_you",
      type: "script",
      schema: z.string().max(12_000),
      defaultValue: DEFAULT_BUMP_CONFIGURATION.thankYouScript,
      label: text("settings.bump-reminder.thanks.label", "Thank-you message"),
      help: text("settings.bump-reminder.thanks.help", "Script sent after a successful bump."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "bump-reminder.reminder",
      type: "script",
      schema: z.string().max(12_000),
      defaultValue: DEFAULT_BUMP_CONFIGURATION.reminderScript,
      label: text("settings.bump-reminder.reminder.label", "Reminder message"),
      help: text("settings.bump-reminder.reminder.help", "Script sent when the wait ends."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "message.create.external",
      order: 500,
      handler: async (event, context) => {
        await service(context).handleSuccessMessage(target(context), event as BumpMessageEvent);
      },
    },
  ],
  intents: ["Guilds", "GuildMessages", "GuildMessageContent"],
  permissions: ["SendMessages", "ManageChannels", "ManageMessages"],
  retention: {
    category: "server activity",
    stores: "operational",
    retention: "Bump counts and reminder state follow member/server retention.",
  },
};
