import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { ConfessionService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const CONFESSION_SERVICE = "confessions.service";

function service(context: CommandContext | EventContext): ConfessionService {
  const value = context.services[CONFESSION_SERVICE];
  if (!(value instanceof ConfessionService)) {
    throw new Error("The confessions service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This command is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const confessionsManifest: ModuleManifest = {
  id: "confessions",
  name: text("modules.confessions.name", "Confessions"),
  description: text(
    "modules.confessions.description",
    "Anonymous member submissions with review, reporting and blind mutes.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["confessions", "post"],
      aliases: ["confess"],
      summary: text("commands.confessions.post.summary", "Post an anonymous confession."),
      description: text(
        "commands.confessions.post.description",
        "Submits a private slash command without exposing the author.",
      ),
      arguments: [
        {
          name: "text",
          description: text("commands.confessions.text", "Confession text."),
          type: "string",
          required: true,
          rest: true,
          maxLength: 2_000,
        },
        {
          name: "category",
          description: text("commands.confessions.category", "Optional category."),
          type: "string",
        },
      ],
      scope: "guild",
      handler: async (context) => {
        if (context.transport !== "slash") {
          return {
            content:
              "Confessions are slash-only. Use `/confessions post` so the text stays private.",
            ephemeral: true,
          };
        }
        const confession = await service(context).submit(target(context), {
          authorId: context.actorId,
          body: String(context.args["text"] ?? ""),
          category: typeof context.args["category"] === "string" ? context.args["category"] : null,
        });
        return {
          content:
            confession.state === "pending"
              ? `Confession #${confession.sequence} was submitted for staff review.`
              : `Confession #${confession.sequence} was posted anonymously.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["confessions", "reply"],
      summary: text("commands.confessions.reply.summary", "Reply anonymously."),
      description: text(
        "commands.confessions.reply.description",
        "Posts into a confession thread anonymously.",
      ),
      arguments: [
        {
          name: "number",
          description: text("commands.confessions.number", "Confession number."),
          type: "number",
          required: true,
          min: 1,
        },
        {
          name: "text",
          description: text("commands.confessions.reply.text", "Reply text."),
          type: "string",
          required: true,
          rest: true,
          maxLength: 2_000,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await service(context).reply(
          target(context),
          Number(context.args["number"]),
          String(context.args["text"] ?? ""),
        );
        return { content: "Anonymous reply posted.", ephemeral: true };
      },
    },
    {
      path: ["confessions", "report"],
      summary: text("commands.confessions.report.summary", "Report a confession."),
      description: text("commands.confessions.report.description", "Sends a confession to staff."),
      arguments: [
        {
          name: "number",
          description: text("commands.confessions.number", "Confession number."),
          type: "number",
          required: true,
          min: 1,
        },
        {
          name: "reason",
          description: text("commands.confessions.reason", "Optional report reason."),
          type: "string",
          rest: true,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await service(context).report(
          target(context),
          Number(context.args["number"]),
          String(context.args["reason"] ?? ""),
        );
        return { content: "Report sent privately to staff.", ephemeral: true };
      },
    },
    {
      path: ["confessions", "mute"],
      summary: text("commands.confessions.mute.summary", "Mute a confession author."),
      description: text(
        "commands.confessions.mute.description",
        "Blocks the anonymous author without revealing who they are.",
      ),
      arguments: [
        {
          name: "number",
          description: text("commands.confessions.number", "Confession number."),
          type: "number",
          required: true,
          min: 1,
        },
        {
          name: "reason",
          description: text("commands.confessions.mute.reason", "Optional reason."),
          type: "string",
          rest: true,
        },
      ],
      permission: "manage_messages",
      scope: "guild",
      handler: async (context) => {
        await service(context).mute(
          target(context),
          Number(context.args["number"]),
          context.actorId,
          String(context.args["reason"] ?? ""),
        );
        return { content: "The author's anonymous key was muted.", ephemeral: true };
      },
    },
    {
      path: ["confessions", "unmute"],
      summary: text("commands.confessions.unmute.summary", "Unmute a confession author."),
      description: text(
        "commands.confessions.unmute.description",
        "Removes the blind author mute.",
      ),
      arguments: [
        {
          name: "number",
          description: text("commands.confessions.number", "Confession number."),
          type: "number",
          required: true,
          min: 1,
        },
      ],
      permission: "manage_messages",
      scope: "guild",
      handler: async (context) => {
        const changed = await service(context).unmute(
          target(context),
          Number(context.args["number"]),
          context.actorId,
        );
        return {
          content: changed ? "The author was unmuted." : "That author was not muted.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["confessions", "approve"],
      summary: text("commands.confessions.approve.summary", "Approve a pending confession."),
      description: text("commands.confessions.approve.description", "Posts a reviewed submission."),
      arguments: [
        {
          name: "number",
          description: text("commands.confessions.number", "Confession number."),
          type: "number",
          required: true,
          min: 1,
        },
      ],
      permission: "manage_messages",
      scope: "guild",
      handler: async (context) => {
        await service(context).approve(
          target(context),
          Number(context.args["number"]),
          context.actorId,
        );
        return { content: "Confession approved.", ephemeral: true };
      },
    },
  ],
  settings: [
    {
      key: "confessions.channel",
      type: "channel",
      schema: z.string().min(1).nullable(),
      defaultValue: null,
      label: text("settings.confessions.channel.label", "Confession channel"),
      help: text("settings.confessions.channel.help", "Where approved confessions are posted."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "confessions.cooldown_seconds",
      type: "duration",
      schema: z.number().int().min(0).max(86_400),
      defaultValue: 60,
      label: text("settings.confessions.cooldown.label", "Confession cooldown"),
      help: text("settings.confessions.cooldown.help", "Seconds between one member's submissions."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "confessions.reject_links",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.confessions.links.label", "Reject links"),
      help: text("settings.confessions.links.help", "Blocks URL and invite links in confessions."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "confessions.review",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.confessions.review.label", "Review before posting"),
      help: text("settings.confessions.review.help", "Holds confessions in a staff queue."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "confessions.author_logging",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.confessions.logging.label", "Log authors to staff"),
      help: text(
        "settings.confessions.logging.help",
        "Stores and reveals authors for future confessions only.",
      ),
      scope: "guild",
      permission: "administrator",
      sensitive: true,
    },
  ],
  events: [
    {
      name: "interaction.confession.review",
      order: 500,
      handler: async (event, context) => {
        const review = event as {
          action?: "approve" | "delete";
          actorId?: string;
          sequence?: number;
        };
        if (
          !review.actorId ||
          !Number.isInteger(review.sequence) ||
          (review.action !== "approve" && review.action !== "delete")
        ) {
          return;
        }
        if (review.action === "approve") {
          await service(context).approve(
            target(context),
            review.sequence as number,
            review.actorId,
          );
        } else {
          await service(context).remove(target(context), review.sequence as number, review.actorId);
        }
      },
    },
  ],
  intents: ["Guilds", "GuildMessages", "GuildMessageReactions"],
  permissions: ["SendMessages", "ManageMessages", "AddReactions"],
  retention: {
    category: "anonymous user submissions",
    stores: "message",
    retention: "Tombstones retain numbering; default author data is only a per-server keyed hash.",
  },
};
