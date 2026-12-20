import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import type { DiscordLogEvent, LogEventGroup, LoggingService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

const EVENTS: Readonly<Record<string, LogEventGroup>> = {
  messageCreate: "messages",
  messageUpdate: "messages",
  messageDelete: "messages",
  messageDeleteBulk: "messages",
  guildMemberAdd: "members",
  guildMemberRemove: "members",
  guildMemberUpdate: "members",
  guildBanAdd: "moderation",
  guildBanRemove: "moderation",
  roleCreate: "roles",
  roleDelete: "roles",
  roleUpdate: "roles",
  channelCreate: "channels",
  channelDelete: "channels",
  channelUpdate: "channels",
  voiceStateUpdate: "voice",
  inviteCreate: "invites",
  inviteDelete: "invites",
  guildUpdate: "server",
  threadCreate: "threads",
  threadDelete: "threads",
  threadUpdate: "threads",
  webhooksUpdate: "integrations",
};

function service(context: CommandContext | EventContext): LoggingService {
  const value = context.services["logging"];
  if (!value) {
    throw new Error(
      "Logging is unavailable because no Discord webhook delivery adapter is configured.",
    );
  }
  return value as LoggingService;
}

function guild(context: CommandContext): string {
  if (!context.guildId) throw new Error("Logging requires a server.");
  return context.guildId;
}

async function list(context: CommandContext) {
  const config = await service(context).configuration(context.botId, guild(context));
  return {
    content:
      config.subscriptions.length === 0
        ? "No log channels are configured."
        : config.subscriptions
            .map(
              (subscription) =>
                `<#${subscription.channelId}>: ${subscription.events.join(", ")}${
                  subscription.paused ? " (paused)" : ""
                }`,
            )
            .join("\n"),
    ephemeral: true,
  };
}

async function add(context: CommandContext) {
  await service(context).subscribe(
    context.botId,
    guild(context),
    String(context.args["channel"] ?? ""),
    String(context.args["events"] ?? "")
      .split(/[\s,]+/u)
      .filter(Boolean),
  );
  return { content: "Log subscription saved." };
}

async function remove(context: CommandContext) {
  await service(context).unsubscribe(
    context.botId,
    guild(context),
    String(context.args["channel"] ?? ""),
    context.args["events"]
      ? String(context.args["events"])
          .split(/[\s,]+/u)
          .filter(Boolean)
      : undefined,
  );
  return { content: "Log subscription updated." };
}

async function format(context: CommandContext) {
  const config = await service(context).configuration(context.botId, guild(context));
  await service(context).save({
    ...config,
    format: String(context.args["style"] ?? "embed") as "embed" | "compact",
  });
  return { content: "Logging format updated." };
}

async function dispatch(event: unknown, context: EventContext, name: string) {
  if (!context.guildId) return;
  const raw = event as Partial<DiscordLogEvent> | undefined;
  const normalized: DiscordLogEvent = {
    type: raw?.type ?? name,
    group: raw?.group ?? EVENTS[name] ?? "server",
    guildId: raw?.guildId ?? context.guildId,
    ...(raw?.actorId ? { actorId: raw.actorId } : {}),
    ...(raw?.targetId ? { targetId: raw.targetId } : {}),
    ...(raw?.sourceChannelId ? { sourceChannelId: raw.sourceChannelId } : {}),
    ...(raw?.sourceMemberRoleIds ? { sourceMemberRoleIds: raw.sourceMemberRoleIds } : {}),
    ...(raw?.sourceBot !== undefined ? { sourceBot: raw.sourceBot } : {}),
    summary: raw?.summary ?? `${name} occurred.`,
    occurredAt: raw?.occurredAt ? new Date(raw.occurredAt) : new Date(),
    ...(raw?.jumpUrl ? { jumpUrl: raw.jumpUrl } : {}),
    ...(raw?.message ? { message: raw.message } : {}),
  };
  if (name === "messageCreate" && normalized.message) {
    await service(context).cacheMessage(
      {
        id: normalized.message.id,
        guildId: normalized.guildId,
        channelId: normalized.sourceChannelId ?? "",
        authorId: normalized.message.authorId,
        content: normalized.message.content,
        attachmentNames: normalized.message.attachmentNames,
        createdAt: normalized.occurredAt,
      },
      context.botId,
    );
    return;
  }
  await service(context).process(normalized, context.botId);
}

export const loggingManifest: ModuleManifest = {
  id: "logging",
  name: text("modules.logging.name", "Logging"),
  description: text(
    "modules.logging.description",
    "Discord event logs with bounded message caching.",
  ),
  defaultEnabled: true,
  intents: [
    "GuildMembers",
    "GuildMessages",
    "MessageContent",
    "GuildModeration",
    "GuildVoiceStates",
  ],
  permissions: ["ViewAuditLog", "ManageWebhooks"],
  retention: {
    category: "message log cache",
    stores: "message",
    retention: "Short-lived message content cache; log configuration persists with the server.",
  },
  commands: [
    {
      path: ["logs", "add"],
      summary: text("commands.logs.add", "Subscribe a log channel."),
      description: text(
        "commands.logs.add.description",
        "Routes event groups or names to one channel.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "channel",
          type: "channel",
          required: true,
          description: text("args.channel", "Log destination."),
        },
        {
          name: "events",
          type: "string",
          required: true,
          rest: true,
          description: text("args.events", "Space or comma-separated events."),
        },
      ],
      handler: add,
    },
    {
      path: ["logs", "remove"],
      summary: text("commands.logs.remove", "Remove log subscriptions."),
      description: text(
        "commands.logs.remove.description",
        "Clears all or selected events from a channel.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "channel",
          type: "channel",
          required: true,
          description: text("args.channel", "Log channel."),
        },
        {
          name: "events",
          type: "string",
          rest: true,
          description: text("args.events", "Optional event list."),
        },
      ],
      handler: remove,
    },
    {
      path: ["logs", "list"],
      summary: text("commands.logs.list", "List log subscriptions."),
      description: text(
        "commands.logs.list.description",
        "Shows channels, event selections and paused entries.",
      ),
      scope: "guild",
      permission: "manage_server",
      handler: list,
    },
    {
      path: ["logs", "format"],
      summary: text("commands.logs.format", "Choose log format."),
      description: text("commands.logs.format.description", "Uses embed or compact entries."),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "style",
          type: "string",
          required: true,
          choices: ["embed", "compact"],
          description: text("args.style", "Entry style."),
        },
      ],
      handler: format,
    },
  ],
  settings: [
    {
      key: "logging.reupload_attachments",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.logging.attachments", "Re-upload deleted attachments"),
      help: text("settings.logging.attachmentsHelp", "Copies small, safe attachments to the log."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "logging.log_bots",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.logging.bots", "Log bot messages"),
      help: text("settings.logging.botsHelp", "Include messages and actions from bots."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "logging.cache_period_hours",
      type: "number",
      schema: z.number().int().min(0).max(72),
      defaultValue: 24,
      label: text("settings.logging.cache", "Message cache period"),
      help: text("settings.logging.cacheHelp", "Hours of recent message content to retain."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: Object.keys(EVENTS).map((name) => ({
    name,
    order: 50,
    handler: async (event: unknown, context: EventContext) => dispatch(event, context, name),
  })),
};
