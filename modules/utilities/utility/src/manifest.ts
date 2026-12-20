import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import type { UtilityService } from "./service.js";
import { characterInfo, safeCalculate } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext | EventContext): UtilityService {
  const value = context.services["utility"];
  if (!value) {
    throw new Error(
      "Utility services are unavailable because no scheduler or Discord adapter is configured.",
    );
  }
  return value as UtilityService;
}

function guild(context: CommandContext): string {
  if (!context.guildId) throw new Error("This utility command requires a server.");
  return context.guildId;
}

export const utilityManifest: ModuleManifest = {
  id: "utility",
  name: text("modules.utility.name", "Utility"),
  description: text(
    "modules.utility.description",
    "Persistent reminders, emoji validation, thread watch and safe text tools.",
  ),
  defaultEnabled: true,
  intents: ["GuildMessages", "GuildMembers"],
  retention: {
    category: "reminders and personal timezones",
    stores: "operational",
    retention:
      "Completed reminders and thread watches are removed by retention policy; personal timezones persist until reset.",
  },
  commands: [
    {
      path: ["utility", "remind"],
      aliases: ["remind"],
      summary: text("commands.utility.remind", "Create a reminder."),
      description: text(
        "commands.utility.remind.description",
        "Schedules a durable reminder with a link back to its context.",
      ),
      scope: "guild",
      cooldownMs: 3_000,
      arguments: [
        {
          name: "when",
          type: "string",
          required: true,
          description: text("args.when", "Duration or ISO date."),
        },
        {
          name: "text",
          type: "string",
          required: true,
          rest: true,
          description: text("args.text", "Reminder text."),
        },
      ],
      handler: async (context) => {
        const reminder = await service(context).createReminder({
          botId: context.botId,
          guildId: guild(context),
          ...(context.channelId ? { channelId: context.channelId } : {}),
          ownerId: context.actorId,
          when: String(context.args["when"] ?? ""),
          text: String(context.args["text"] ?? ""),
        });
        return {
          content: `Reminder ${reminder.id} scheduled for <t:${Math.floor(reminder.runAt.getTime() / 1000)}:R>.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["utility", "remind-repeat"],
      aliases: ["remind repeat"],
      summary: text("commands.utility.remindRepeat", "Create a repeating reminder."),
      description: text(
        "commands.utility.remindRepeat.description",
        "Schedules a recurring durable reminder.",
      ),
      scope: "guild",
      arguments: [
        {
          name: "interval",
          type: "duration",
          required: true,
          description: text("args.interval", "Repeat interval."),
        },
        {
          name: "text",
          type: "string",
          required: true,
          rest: true,
          description: text("args.text", "Reminder text."),
        },
      ],
      handler: async (context) => {
        const interval = Number(context.args["interval"] ?? 0);
        if (interval < 60_000)
          throw new Error("Repeating reminders must be at least one minute apart.");
        const reminder = await service(context).createReminder({
          botId: context.botId,
          guildId: guild(context),
          ...(context.channelId ? { channelId: context.channelId } : {}),
          ownerId: context.actorId,
          when: `${Math.floor(interval / 1_000)}s`,
          text: String(context.args["text"] ?? ""),
          repeatMs: interval,
        });
        return { content: `Repeating reminder ${reminder.id} scheduled.`, ephemeral: true };
      },
    },
    {
      path: ["utility", "remind-list"],
      aliases: ["remind list"],
      summary: text("commands.utility.remindList", "List reminders."),
      description: text(
        "commands.utility.remindList.description",
        "Shows only the caller's reminders.",
      ),
      scope: "guild",
      handler: async (context) => {
        const reminders = await service(context).listReminders(context.botId, context.actorId);
        return {
          content:
            reminders.length === 0
              ? "You have no reminders."
              : reminders
                  .slice(0, 20)
                  .map(
                    (reminder) =>
                      `${reminder.id}: <t:${Math.floor(reminder.runAt.getTime() / 1000)}:R> — ${reminder.text}`,
                  )
                  .join("\n"),
          ephemeral: true,
        };
      },
    },
    {
      path: ["utility", "remind-remove"],
      aliases: ["remind remove"],
      summary: text("commands.utility.remindRemove", "Remove a reminder."),
      description: text(
        "commands.utility.remindRemove.description",
        "Deletes only a reminder owned by the caller.",
      ),
      scope: "guild",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("args.id", "Reminder id."),
        },
      ],
      handler: async (context) => {
        const removed = await service(context).removeReminder(
          context.botId,
          context.actorId,
          String(context.args["id"] ?? ""),
        );
        return {
          content: removed ? "Reminder removed." : "That reminder was not found.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["utility", "timezone"],
      aliases: ["timezone set"],
      summary: text("commands.utility.timezone", "Set a timezone."),
      description: text(
        "commands.utility.timezone.description",
        "Stores an IANA timezone for reminder dates.",
      ),
      scope: "both",
      arguments: [
        {
          name: "zone",
          type: "string",
          required: true,
          description: text("args.zone", "IANA timezone."),
        },
      ],
      handler: async (context) => ({
        content: `Timezone set to ${await service(context).setTimezone(
          context.botId,
          context.actorId,
          String(context.args["zone"] ?? ""),
        )}.`,
        ephemeral: true,
      }),
    },
    {
      path: ["utility", "calc"],
      aliases: ["calc"],
      summary: text("commands.utility.calc", "Calculate an expression."),
      description: text(
        "commands.utility.calc.description",
        "Evaluates a bounded arithmetic parser, never JavaScript.",
      ),
      scope: "both",
      arguments: [
        {
          name: "expression",
          type: "string",
          required: true,
          rest: true,
          description: text("args.expression", "Arithmetic expression."),
        },
      ],
      handler: async (context) => ({
        content: `Result: ${safeCalculate(String(context.args["expression"] ?? ""))}`,
      }),
    },
    {
      path: ["utility", "charinfo"],
      aliases: ["charinfo"],
      summary: text("commands.utility.charinfo", "Inspect characters."),
      description: text(
        "commands.utility.charinfo.description",
        "Shows Unicode code points without executing content.",
      ),
      scope: "both",
      arguments: [
        {
          name: "text",
          type: "string",
          required: true,
          rest: true,
          maxLength: 2000,
          description: text("args.text", "Text to inspect."),
        },
      ],
      handler: async (context) => ({
        content: characterInfo(String(context.args["text"] ?? ""))
          .map((item) => `${item.character === "\n" ? "\\n" : item.character} ${item.codePoint}`)
          .join("\n"),
        ephemeral: true,
      }),
    },
    {
      path: ["utility", "emoji-add"],
      aliases: ["emoji add"],
      summary: text("commands.utility.emojiAdd", "Add an emoji from a supplied image."),
      description: text(
        "commands.utility.emojiAdd.description",
        "Fetches and uploads through the hardened image adapter.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "image",
          type: "string",
          required: true,
          description: text("args.image", "HTTPS image URL supplied by the caller."),
        },
        {
          name: "name",
          type: "string",
          required: true,
          description: text("args.name", "Emoji name."),
        },
      ],
      handler: async (context) => {
        const resolver = context.services["emojiSourceResolver"];
        if (typeof resolver !== "function") {
          throw new Error(
            "Emoji upload is unavailable because the hardened fetcher is not configured.",
          );
        }
        const source = await (
          resolver as (input: { url: string; name: string }) => Promise<{
            url: string;
            name: string;
            bytes: number;
            contentType: "image/png" | "image/gif" | "image/webp" | "image/jpeg";
          }>
        )({
          url: String(context.args["image"] ?? ""),
          name: String(context.args["name"] ?? ""),
        });
        const emoji = await service(context).addEmoji(guild(context), source);
        return { content: `Added emoji ${emoji.name} (\`${emoji.id}\`).` };
      },
    },
    {
      path: ["thread", "rename"],
      summary: text("commands.thread.rename", "Rename an owned thread."),
      description: text(
        "commands.thread.rename.description",
        "Allows a thread creator or moderator to rename it.",
      ),
      scope: "guild",
      arguments: [
        {
          name: "thread",
          type: "channel",
          required: true,
          description: text("args.thread", "Thread id."),
        },
        {
          name: "name",
          type: "string",
          required: true,
          rest: true,
          description: text("args.name", "New thread name."),
        },
      ],
      handler: async (context) => {
        const creatorId = context.services["threadCreatorId"];
        if (typeof creatorId !== "string") {
          throw new Error("The selected thread owner is unavailable; refusing to rename it.");
        }
        await service(context).renameOwnThread(
          guild(context),
          String(context.args["thread"] ?? ""),
          String(context.args["name"] ?? ""),
          context.actorId,
          creatorId,
          context.services["canManageThreads"] === true,
        );
        return { content: "Thread renamed." };
      },
    },
    {
      path: ["thread", "watch"],
      summary: text("commands.thread.watch", "Keep a thread open."),
      description: text(
        "commands.thread.watch.description",
        "Reopens a watched thread if Discord archives it.",
      ),
      scope: "guild",
      permission: "manage_messages",
      arguments: [
        {
          name: "thread",
          type: "channel",
          required: true,
          description: text("args.thread", "Thread to watch."),
        },
      ],
      handler: async (context) => {
        await service(context).watchThread(context.botId, guild(context), {
          botId: context.botId,
          guildId: guild(context),
          threadId: String(context.args["thread"] ?? ""),
          creatorId: context.actorId,
          watchedAt: new Date(),
        });
        return { content: "Thread watch saved." };
      },
    },
    {
      path: ["thread", "unwatch"],
      summary: text("commands.thread.unwatch", "Stop watching a thread."),
      description: text("commands.thread.unwatch.description", "Leaves future archiving alone."),
      scope: "guild",
      permission: "manage_messages",
      arguments: [
        {
          name: "thread",
          type: "channel",
          required: true,
          description: text("args.thread", "Thread to unwatch."),
        },
      ],
      handler: async (context) => {
        await service(context).unwatchThread(
          context.botId,
          guild(context),
          String(context.args["thread"] ?? ""),
        );
        return { content: "Thread is no longer watched." };
      },
    },
    {
      path: ["thread", "watched"],
      summary: text("commands.thread.watched", "List watched threads."),
      description: text("commands.thread.watched.description", "Shows watched thread ids."),
      scope: "guild",
      permission: "manage_messages",
      handler: async (context) => {
        const threads = await service(context).watchedThreads(context.botId, guild(context));
        return {
          content: threads.length
            ? threads.map((thread) => `<#${thread.threadId}>`).join("\n")
            : "No threads are watched.",
          ephemeral: true,
        };
      },
    },
  ],
  settings: [
    {
      key: "utility.reminders.max",
      type: "number",
      schema: z.number().int().min(1).max(1_000),
      defaultValue: 100,
      label: text("settings.utility.reminders", "Reminder limit"),
      help: text("settings.utility.remindersHelp", "Maximum active reminders per member."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "utility.threads.watched.max",
      type: "number",
      schema: z.number().int().min(1).max(1_000),
      defaultValue: 100,
      label: text("settings.utility.threads", "Watched thread limit"),
      help: text("settings.utility.threadsHelp", "Maximum watched threads per server."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "threadUpdate",
      order: 30,
      handler: async (event, context) => {
        const value = event as { id?: string; archived?: boolean; newlyArchived?: boolean };
        if (
          context.guildId &&
          value.id &&
          (value.archived === true || value.newlyArchived === true)
        ) {
          await service(context).onThreadArchived(context.botId, context.guildId, value.id);
        }
      },
    },
  ],
};
