import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { StarboardService } from "./service.js";
import type { StarboardDeleteEvent, StarboardReactionEvent } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const STARBOARD_SERVICE = "starboard.service";

function service(context: CommandContext | EventContext): StarboardService {
  const value = context.services[STARBOARD_SERVICE];
  if (!(value instanceof StarboardService)) {
    throw new Error("The starboard service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const starboardManifest: ModuleManifest = {
  id: "starboard",
  name: text("modules.starboard.name", "Starboard"),
  description: text(
    "modules.starboard.description",
    "Reposts messages that earn enough configured reactions.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["starboard", "add"],
      summary: text("commands.starboard.add.summary", "Create a starboard."),
      description: text(
        "commands.starboard.add.description",
        "Binds an emoji to a showcase channel.",
      ),
      arguments: [
        {
          name: "channel",
          description: text("commands.starboard.channel", "Board channel."),
          type: "channel",
          required: true,
        },
        {
          name: "emoji",
          description: text("commands.starboard.emoji", "Trigger emoji."),
          type: "string",
          required: true,
        },
        {
          name: "threshold",
          description: text("commands.starboard.threshold", "Required unique reactions."),
          type: "number",
          min: 1,
          max: 1_000,
        },
      ],
      permission: "manage_server",
      botPermissions: ["send_messages"],
      scope: "guild",
      handler: async (context) => {
        const board = await service(context).add(
          target(context),
          String(context.args["channel"] ?? ""),
          String(context.args["emoji"] ?? ""),
          Number(context.args["threshold"] ?? 3),
        );
        return { content: `Starboard created: \`${board.id}\`.`, ephemeral: true };
      },
    },
    {
      path: ["starboard", "remove"],
      summary: text("commands.starboard.remove.summary", "Remove a starboard."),
      description: text(
        "commands.starboard.remove.description",
        "Deletes the board and its entries.",
      ),
      arguments: [
        {
          name: "board_id",
          description: text("commands.starboard.board_id", "Board id."),
          type: "string",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const removed = await service(context).remove(
          target(context),
          String(context.args["board_id"] ?? ""),
        );
        return {
          content: removed ? "Starboard removed." : "Starboard not found.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["starboard", "list"],
      summary: text("commands.starboard.list.summary", "List starboards."),
      description: text(
        "commands.starboard.list.description",
        "Shows channels, emoji and thresholds.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const boards = await service(context).list(target(context));
        return {
          content:
            boards
              .map(
                (board) =>
                  `- \`${board.id}\` <#${board.channelId}> ${board.emoji} × ${board.threshold}${board.locked ? " (locked)" : ""}`,
              )
              .join("\n") || "No starboards are configured.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["starboard", "threshold"],
      summary: text("commands.starboard.threshold.summary", "Change a threshold."),
      description: text(
        "commands.starboard.threshold.description",
        "Changes a board's required reactions.",
      ),
      arguments: [
        {
          name: "board_id",
          description: text("commands.starboard.board_id", "Board id."),
          type: "string",
          required: true,
        },
        {
          name: "number",
          description: text("commands.starboard.threshold.number", "New threshold."),
          type: "number",
          required: true,
          min: 1,
          max: 1_000,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        await service(context).setThreshold(
          target(context),
          String(context.args["board_id"] ?? ""),
          Number(context.args["number"]),
        );
        return { content: "Starboard threshold updated.", ephemeral: true };
      },
    },
    {
      path: ["starboard", "lock"],
      summary: text("commands.starboard.lock.summary", "Lock or unlock a starboard."),
      description: text("commands.starboard.lock.description", "Pauses creation of new entries."),
      arguments: [
        {
          name: "board_id",
          description: text("commands.starboard.board_id", "Board id."),
          type: "string",
          required: true,
        },
        {
          name: "enabled",
          description: text("commands.starboard.lock.enabled", "Whether new entries are paused."),
          type: "boolean",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        await service(context).setLocked(
          target(context),
          String(context.args["board_id"] ?? ""),
          context.args["enabled"] === true,
        );
        return { content: "Starboard lock state updated.", ephemeral: true };
      },
    },
  ],
  settings: [
    {
      key: "starboard.self_star",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.starboard.self.label", "Count self-stars"),
      help: text(
        "settings.starboard.self.help",
        "Counts an author's reaction to their own message.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "starboard.keep_below_threshold",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.starboard.keep.label", "Keep fallen entries"),
      help: text(
        "settings.starboard.keep.help",
        "Leaves posted entries when they fall below threshold.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "starboard.maximum_age_days",
      type: "number",
      schema: z.number().int().min(1).max(3_650),
      defaultValue: 30,
      label: text("settings.starboard.age.label", "Maximum message age"),
      help: text("settings.starboard.age.help", "Messages older than this are not posted."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "message.reaction.add",
      order: 500,
      handler: async (event, context) => {
        await service(context).reconcileReaction(target(context), event as StarboardReactionEvent);
      },
    },
    {
      name: "message.reaction.remove",
      order: 500,
      handler: async (event, context) => {
        await service(context).reconcileReaction(target(context), event as StarboardReactionEvent);
      },
    },
    {
      name: "message.delete",
      order: 700,
      handler: async (event, context) => {
        await service(context).originalDeleted(target(context), event as StarboardDeleteEvent);
      },
    },
  ],
  intents: ["Guilds", "GuildMessages", "GuildMessageReactions"],
  permissions: ["ReadMessageHistory", "AddReactions", "ManageMessages", "SendMessages"],
  retention: {
    category: "reposted public messages",
    stores: "operational",
    retention: "Entries are removed with the board or original message.",
  },
};
