import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import type { MemberSystemEvent, SystemMessageKind, SystemMessageService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext | EventContext): SystemMessageService {
  const value = context.services["systemMessages"];
  if (!value) {
    throw new Error(
      "System messages are unavailable because no Discord message adapter is configured.",
    );
  }
  return value as SystemMessageService;
}

function guild(context: CommandContext): string {
  if (!context.guildId) throw new Error("System messages require a server.");
  return context.guildId;
}

async function addRoute(context: CommandContext, kind: SystemMessageKind) {
  const config = await service(context).configuration(context.botId, guild(context));
  const channelId = String(context.args["channel"] ?? "");
  const script = String(context.args["script"] ?? "");
  await service(context).save({
    ...config,
    routes: [
      ...config.routes.filter((route) => route.kind !== kind || route.channelId !== channelId),
      { kind, channelId, script, enabled: true },
    ],
  });
  return { content: `Saved ${kind} message for <#${channelId}>.`, ephemeral: true };
}

async function list(context: CommandContext) {
  const config = await service(context).configuration(context.botId, guild(context));
  return {
    content:
      config.routes.length === 0
        ? "No system messages are configured."
        : config.routes
            .map(
              (route) =>
                `${route.kind}: ${route.channelId ? `<#${route.channelId}>` : "DM"}${
                  route.enabled ? "" : " (off)"
                }`,
            )
            .join("\n"),
    ephemeral: true,
  };
}

async function preview(context: CommandContext) {
  const kind = String(context.args["kind"] ?? "welcome") as SystemMessageKind;
  const event: MemberSystemEvent = {
    kind:
      kind === "welcome"
        ? "join"
        : kind === "goodbye"
          ? "leave"
          : kind === "boost-removed"
            ? "boost-removed"
            : "boost",
    botId: context.botId,
    guildId: guild(context),
    guildName: String(context.services["guildName"] ?? "this server"),
    memberId: context.actorId,
    memberName: String(context.services["actorName"] ?? "member"),
    isBot: false,
    verified: true,
    memberCount: Number(context.services["guildMemberCount"] ?? 1),
    boostCount: Number(context.services["guildBoostCount"] ?? 0),
    boostTier: Number(context.services["guildBoostTier"] ?? 0),
    occurredAt: new Date(),
    raidActive: false,
  };
  const rendered = await service(context).preview(kind, event);
  if (!rendered) return { content: `No ${kind} message is configured.`, ephemeral: true };
  return {
    content:
      rendered.content ??
      `Preview contains ${rendered.embeds?.length ?? rendered.components?.length ?? 0} scripted part(s).`,
    ephemeral: true,
  };
}

function normalizedEvent(event: unknown): MemberSystemEvent | undefined {
  if (!event || typeof event !== "object") return undefined;
  const value = event as Partial<MemberSystemEvent>;
  if (
    !value.kind ||
    !value.botId ||
    !value.guildId ||
    !value.memberId ||
    !value.guildName ||
    value.memberName === undefined ||
    !value.occurredAt
  ) {
    return undefined;
  }
  return {
    kind: value.kind,
    botId: value.botId,
    guildId: value.guildId,
    guildName: value.guildName,
    memberId: value.memberId,
    memberName: value.memberName,
    isBot: value.isBot ?? false,
    verified: value.verified ?? false,
    memberCount: value.memberCount ?? 0,
    boostCount: value.boostCount ?? 0,
    boostTier: value.boostTier ?? 0,
    occurredAt: new Date(value.occurredAt),
    raidActive: value.raidActive ?? false,
  };
}

async function eventHandler(event: unknown, context: EventContext) {
  const normalized = normalizedEvent(event);
  if (!normalized) throw new Error("System messages received an incomplete Discord member event.");
  await service(context).process(normalized);
}

export const systemMessagesManifest: ModuleManifest = {
  id: "system-messages",
  name: text("modules.systemMessages.name", "System messages"),
  description: text(
    "modules.systemMessages.description",
    "Welcome, leave, boost, join DM and join-ping scripts.",
  ),
  defaultEnabled: true,
  intents: ["GuildMembers"],
  retention: {
    category: "system message scripts",
    stores: "configuration",
    retention: "Retained with server configuration; delivery state is transient.",
  },
  commands: [
    {
      path: ["system-messages", "welcome-add"],
      aliases: ["welcome add"],
      summary: text("commands.welcome.add", "Add a welcome message."),
      description: text(
        "commands.welcome.add.description",
        "Saves a scripted message for a channel.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "channel",
          type: "channel",
          required: true,
          description: text("args.channel", "Welcome channel."),
        },
        {
          name: "script",
          type: "string",
          required: true,
          rest: true,
          description: text("args.script", "OpenBotia script."),
        },
      ],
      handler: (context) => addRoute(context, "welcome"),
    },
    {
      path: ["system-messages", "goodbye-add"],
      aliases: ["goodbye add"],
      summary: text("commands.goodbye.add", "Add a goodbye message."),
      description: text("commands.goodbye.add.description", "Saves a leave script."),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "channel",
          type: "channel",
          required: true,
          description: text("args.channel", "Goodbye channel."),
        },
        {
          name: "script",
          type: "string",
          required: true,
          rest: true,
          description: text("args.script", "OpenBotia script."),
        },
      ],
      handler: (context) => addRoute(context, "goodbye"),
    },
    {
      path: ["system-messages", "boost-add"],
      aliases: ["boost add"],
      summary: text("commands.boost.add", "Add a boost message."),
      description: text("commands.boost.add.description", "Saves a boost script."),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "channel",
          type: "channel",
          required: true,
          description: text("args.channel", "Boost channel."),
        },
        {
          name: "script",
          type: "string",
          required: true,
          rest: true,
          description: text("args.script", "OpenBotia script."),
        },
      ],
      handler: (context) => addRoute(context, "boost"),
    },
    {
      path: ["system-messages", "list"],
      aliases: ["welcome list"],
      summary: text("commands.systemMessages.list", "List system messages."),
      description: text("commands.systemMessages.list.description", "Shows configured routes."),
      scope: "guild",
      permission: "manage_server",
      handler: list,
    },
    {
      path: ["system-messages", "preview"],
      aliases: ["welcome test"],
      summary: text("commands.systemMessages.preview", "Preview a system message."),
      description: text(
        "commands.systemMessages.preview.description",
        "Renders a route with the caller.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "kind",
          type: "string",
          required: true,
          choices: ["welcome", "goodbye", "boost", "boost-removed", "join-dm"],
          description: text("args.kind", "Message kind."),
        },
      ],
      handler: preview,
    },
  ],
  settings: [
    {
      key: "system_messages.welcome_bots",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.systemMessages.bots", "Welcome bots"),
      help: text("settings.systemMessages.botsHelp", "Send welcome messages for bot joins."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "system_messages.wait_verification",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.systemMessages.verification", "Wait for verification"),
      help: text(
        "settings.systemMessages.verificationHelp",
        "Delay welcome delivery until verification.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    { name: "guildMemberAdd", order: 30, handler: eventHandler },
    { name: "guildMemberRemove", order: 30, handler: eventHandler },
    { name: "guildMemberUpdate", order: 30, handler: eventHandler },
  ],
};
