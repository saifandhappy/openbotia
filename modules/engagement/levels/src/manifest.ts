import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { LevelService } from "./service.js";
import type { MessageXpInput, VoiceXpInput } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const LEVEL_SERVICE = "levels.service";

function service(context: CommandContext | EventContext): LevelService {
  const value = context.services[LEVEL_SERVICE];
  if (!(value instanceof LevelService)) {
    throw new Error("The levels service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const levelsManifest: ModuleManifest = {
  id: "levels",
  name: text("modules.levels.name", "Levels"),
  description: text(
    "modules.levels.description",
    "Message and voice XP, leaderboards and level reward roles.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["levels", "setup"],
      summary: text("commands.levels.setup.summary", "Enable levels with safe defaults."),
      description: text("commands.levels.setup.description", "Enables the level system."),
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const rank = await service(context).rank(target(context), context.actorId);
        return {
          content: `Levels are ready. You are level ${rank.level} with ${rank.totalXp} XP.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["levels", "role", "add"],
      summary: text("commands.levels.role.add.summary", "Add a level reward."),
      description: text("commands.levels.role.add.description", "Awards a role at a chosen level."),
      arguments: [
        {
          name: "level",
          description: text("commands.levels.level", "Required level."),
          type: "number",
          required: true,
          min: 1,
          max: 100_000,
        },
        {
          name: "role",
          description: text("commands.levels.role", "Role id."),
          type: "role",
          required: true,
        },
      ],
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        await service(context).addReward(target(context), {
          level: Number(context.args["level"]),
          roleId: String(context.args["role"] ?? ""),
        });
        return { content: "Level reward added.", ephemeral: true };
      },
    },
    {
      path: ["levels", "role", "remove"],
      summary: text("commands.levels.role.remove.summary", "Remove a level reward."),
      description: text(
        "commands.levels.role.remove.description",
        "Stops a role from being awarded.",
      ),
      arguments: [
        {
          name: "level",
          description: text("commands.levels.level", "Required level."),
          type: "number",
          required: true,
          min: 1,
        },
        {
          name: "role",
          description: text("commands.levels.role", "Role id."),
          type: "role",
          required: true,
        },
      ],
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        const removed = await service(context).removeReward(
          target(context),
          Number(context.args["level"]),
          String(context.args["role"] ?? ""),
        );
        return {
          content: removed ? "Level reward removed." : "That reward did not exist.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["levels", "set"],
      summary: text("commands.levels.set.summary", "Set a member level."),
      description: text("commands.levels.set.description", "Replaces a member's XP with a level."),
      arguments: [
        {
          name: "member",
          description: text("commands.levels.member", "Member id."),
          type: "member",
          required: true,
        },
        {
          name: "level",
          description: text("commands.levels.level", "New level."),
          type: "number",
          required: true,
          min: 0,
          max: 100_000,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        await service(context).setLevel(
          target(context),
          String(context.args["member"] ?? ""),
          Number(context.args["level"]),
        );
        await service(context).flush(target(context));
        return { content: "Member level updated.", ephemeral: true };
      },
    },
    {
      path: ["levels", "ignore"],
      summary: text("commands.levels.ignore.summary", "Ignore an XP source."),
      description: text(
        "commands.levels.ignore.description",
        "Excludes a channel, role or member.",
      ),
      arguments: [
        {
          name: "kind",
          description: text("commands.levels.ignore.kind", "Subject type."),
          type: "string",
          required: true,
          choices: ["channel", "role", "member"],
        },
        {
          name: "id",
          description: text("commands.levels.ignore.id", "Discord id."),
          type: "string",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const type = String(context.args["kind"]);
        if (type !== "channel" && type !== "role" && type !== "member") {
          throw new Error("Choose channel, role or member.");
        }
        await service(context).setIgnored(target(context), {
          type,
          id: String(context.args["id"] ?? ""),
        });
        return { content: "The XP source is now ignored.", ephemeral: true };
      },
    },
    {
      path: ["rank"],
      summary: text("commands.rank.summary", "Show a member rank."),
      description: text("commands.rank.description", "Shows level, XP and position."),
      arguments: [
        {
          name: "member",
          description: text("commands.rank.member", "Member id; defaults to you."),
          type: "member",
        },
      ],
      scope: "guild",
      handler: async (context) => {
        const memberId = String(context.args["member"] ?? context.actorId);
        const rank = await service(context).rank(target(context), memberId);
        return {
          content: `Rank #${rank.rank}: level ${rank.level}, ${rank.totalXp} XP (${rank.nextLevelXp} XP to the next level total).`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["leaderboard"],
      summary: text("commands.leaderboard.summary", "Show the XP leaderboard."),
      description: text(
        "commands.leaderboard.description",
        "Ranks members by total, text or voice XP.",
      ),
      arguments: [
        {
          name: "kind",
          description: text("commands.leaderboard.kind", "Leaderboard source."),
          type: "string",
          choices: ["total", "text", "voice"],
        },
        {
          name: "page_size",
          description: text("commands.leaderboard.page_size", "Entries to show."),
          type: "number",
          min: 1,
          max: 25,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        const rawKind = String(context.args["kind"] ?? "total");
        const kind = rawKind === "text" || rawKind === "voice" ? rawKind : "total";
        const rows = await service(context).leaderboard(
          target(context),
          kind,
          Number(context.args["page_size"] ?? 10),
        );
        return {
          content:
            rows
              .map(
                (row) =>
                  `${row.rank}. <@${row.member.memberId}> — level ${row.level}, ${row.totalXp} XP`,
              )
              .join("\n") || "No members have earned XP yet.",
          ephemeral: true,
        };
      },
    },
  ],
  settings: [
    {
      key: "levels.message_minimum",
      type: "number",
      schema: z.number().int().min(0).max(1_000),
      defaultValue: 15,
      label: text("settings.levels.message_minimum.label", "Minimum message XP"),
      help: text("settings.levels.message_minimum.help", "Lowest XP for one counted message."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "levels.message_maximum",
      type: "number",
      schema: z.number().int().min(0).max(1_000),
      defaultValue: 25,
      label: text("settings.levels.message_maximum.label", "Maximum message XP"),
      help: text("settings.levels.message_maximum.help", "Highest XP for one counted message."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "levels.message_cooldown_seconds",
      type: "duration",
      schema: z.number().int().min(5).max(86_400),
      defaultValue: 60,
      label: text("settings.levels.cooldown.label", "Message cooldown"),
      help: text("settings.levels.cooldown.help", "Seconds between counted messages."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "levels.voice_xp_per_minute",
      type: "number",
      schema: z.number().int().min(0).max(100),
      defaultValue: 5,
      label: text("settings.levels.voice_rate.label", "Voice XP per minute"),
      help: text("settings.levels.voice_rate.help", "XP earned per eligible voice minute."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "levels.stack_rewards",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.levels.stack.label", "Stack reward roles"),
      help: text("settings.levels.stack.help", "Keep earlier reward roles after a later one."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "levels.public_leaderboard",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.levels.public.label", "Public leaderboard"),
      help: text("settings.levels.public.help", "Publish this server's leaderboard."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "message.create",
      order: 500,
      handler: async (event, context) => {
        const message = event as MessageXpInput;
        if (!message.memberId || !message.channelId || typeof message.content !== "string") {
          return;
        }
        await service(context).recordMessage(target(context), message);
      },
    },
    {
      name: "voice.state.update",
      order: 600,
      handler: async (event, context) => {
        const voice = event as VoiceXpInput;
        if (!voice.memberId || !Number.isFinite(voice.elapsedMinutes)) {
          return;
        }
        await service(context).recordVoice(target(context), voice);
      },
    },
  ],
  intents: ["Guilds", "GuildMessages", "GuildVoiceStates"],
  permissions: ["ManageRoles", "SendMessages"],
  retention: {
    category: "member activity",
    stores: "operational",
    retention: "Exportable member activity and deleted on a verified erasure request.",
  },
};
