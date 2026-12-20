import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import type { AutomodConfiguration, AutomodMessage, AutomodService } from "./service.js";
import { AUTOMOD_FILTERS, defaultAutomodConfiguration, validateRegexPattern } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext | EventContext): AutomodService {
  const value = context.services["automod"];
  if (!value) {
    throw new Error(
      "Automod is unavailable because its Discord message gateway is not configured.",
    );
  }
  return value as AutomodService;
}

function messageFromEvent(event: unknown): AutomodMessage | undefined {
  if (!event || typeof event !== "object") return undefined;
  const value = event as Partial<AutomodMessage>;
  if (
    !value.id ||
    !value.guildId ||
    !value.channelId ||
    !value.authorId ||
    value.content === undefined ||
    !value.createdAt
  ) {
    return undefined;
  }
  return {
    id: value.id,
    guildId: value.guildId,
    channelId: value.channelId,
    authorId: value.authorId,
    content: value.content,
    attachmentCount: value.attachmentCount ?? 0,
    mentionCount: value.mentionCount ?? 0,
    isBot: value.isBot ?? false,
    isWebhook: value.isWebhook ?? false,
    memberRoleIds: value.memberRoleIds ?? [],
    isAdministrator: value.isAdministrator ?? false,
    hasManageMessages: value.hasManageMessages ?? false,
    ...(value.recentMessages ? { recentMessages: value.recentMessages } : {}),
    createdAt: new Date(value.createdAt),
  };
}

async function configuration(context: CommandContext): Promise<AutomodConfiguration> {
  if (!context.guildId) throw new Error("Automod requires a server.");
  return (
    (await service(context).configuration(context.botId, context.guildId)) ??
    defaultAutomodConfiguration(context.botId, context.guildId)
  );
}

async function status(context: CommandContext) {
  const config = await configuration(context);
  const enabled = AUTOMOD_FILTERS.filter((filter) => config.filters[filter]?.enabled);
  return {
    content:
      enabled.length === 0
        ? "No automod filters are enabled."
        : `Enabled filters: ${enabled.join(", ")}.`,
    ephemeral: true,
  };
}

async function configure(context: CommandContext) {
  const config = await configuration(context);
  const filter = String(
    context.args["filter"] ?? "",
  ).toLocaleLowerCase() as (typeof AUTOMOD_FILTERS)[number];
  if (!AUTOMOD_FILTERS.includes(filter)) throw new Error("Unknown automod filter.");
  const enabled = String(context.args["state"] ?? "off") === "on";
  const action = String(context.flags["action"] ?? "delete");
  if (!["delete", "warn", "timeout", "jail", "kick", "ban"].includes(action)) {
    throw new Error("Unknown automod action.");
  }
  const rule = config.filters[filter] ?? {
    enabled: false,
    actions: [{ at: 1, action: "delete" as const }],
  };
  const threshold = context.flags["threshold"];
  await service(context).save({
    ...config,
    filters: {
      ...config.filters,
      [filter]: {
        ...rule,
        enabled,
        ...(typeof threshold === "number" ? { threshold } : {}),
        actions: [
          { at: 1, action: action as "delete" | "warn" | "timeout" | "jail" | "kick" | "ban" },
        ],
      },
    },
  });
  return { content: `${filter} is now ${enabled ? "enabled" : "disabled"}.` };
}

async function addWord(context: CommandContext) {
  const config = await configuration(context);
  const words = String(context.args["word"] ?? "")
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean);
  if (words.length === 0) throw new Error("At least one blocked word is required.");
  if (new Set([...config.blockedWords, ...words]).size > 1_000) {
    throw new Error("This server may keep at most 1,000 blocked words.");
  }
  await service(context).save({
    ...config,
    blockedWords: [...new Set([...config.blockedWords, ...words])],
  });
  return { content: `Added ${words.length} blocked word(s).`, ephemeral: true };
}

async function addRegex(context: CommandContext) {
  const config = await configuration(context);
  const name = String(context.args["name"] ?? "");
  const source = String(context.args["pattern"] ?? "");
  validateRegexPattern(name, source);
  if (config.patterns.length >= 50) throw new Error("This server may keep at most 50 patterns.");
  await service(context).save({
    ...config,
    patterns: [...config.patterns.filter((pattern) => pattern.name !== name), { name, source }],
  });
  return { content: `Saved regex "${name}".`, ephemeral: true };
}

async function test(context: CommandContext) {
  const event = {
    id: crypto.randomUUID(),
    guildId: context.guildId ?? "",
    channelId: context.channelId ?? "",
    authorId: context.actorId,
    content: String(context.args["text"] ?? ""),
    attachmentCount: 0,
    mentionCount: 0,
    isBot: false,
    isWebhook: false,
    memberRoleIds: [],
    isAdministrator: false,
    hasManageMessages: false,
    createdAt: new Date(),
  } satisfies AutomodMessage;
  const matches = await service(context).test(event, context.botId, await configuration(context));
  return {
    content:
      matches.length === 0
        ? "No enabled filter matches that text."
        : matches.map((match) => `${match.filter}: ${match.detail}`).join("\n"),
    ephemeral: true,
  };
}

async function eventHandler(event: unknown, context: EventContext) {
  const message = messageFromEvent(event);
  if (!message) throw new Error("Automod received an invalid Discord message event.");
  await service(context).process(message, context.botId);
}

export const automodManifest: ModuleManifest = {
  id: "automod",
  name: text("modules.automod.name", "Automod"),
  description: text("modules.automod.description", "Content filters and escalation actions."),
  defaultEnabled: true,
  intents: ["GuildMessages", "MessageContent"],
  permissions: ["ManageMessages", "ModerateMembers"],
  retention: {
    category: "automod violations",
    stores: "message",
    retention: "Violation excerpts expire after the configured operational retention period.",
  },
  commands: [
    {
      path: ["automod", "status"],
      aliases: ["automod"],
      summary: text("commands.automod.status", "Show automod status."),
      description: text("commands.automod.status.description", "Lists enabled filters."),
      scope: "guild",
      permission: "manage_server",
      handler: status,
    },
    {
      path: ["automod", "set"],
      aliases: ["filter"],
      summary: text("commands.automod.set", "Configure a filter."),
      description: text("commands.automod.set.description", "Enables or disables one filter."),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "filter",
          type: "string",
          required: true,
          choices: [...AUTOMOD_FILTERS],
          description: text("args.filter", "Filter name."),
        },
        {
          name: "state",
          type: "string",
          required: true,
          choices: ["on", "off"],
          description: text("args.state", "Whether it is enabled."),
        },
      ],
      flags: [
        {
          name: "threshold",
          type: "number",
          min: 1,
          max: 127,
          description: text("flags.threshold", "Filter threshold."),
        },
        {
          name: "action",
          type: "string",
          choices: ["delete", "warn", "timeout", "jail", "kick", "ban"],
          description: text("flags.action", "First action."),
        },
      ],
      handler: configure,
    },
    {
      path: ["automod", "word-add"],
      aliases: ["automod words add"],
      summary: text("commands.automod.wordAdd", "Add blocked words."),
      description: text(
        "commands.automod.wordAdd.description",
        "Adds comma-separated blocked words.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "word",
          type: "string",
          required: true,
          rest: true,
          description: text("args.word", "Word or comma-separated words."),
        },
      ],
      handler: addWord,
    },
    {
      path: ["automod", "regex-add"],
      aliases: ["automod regex add"],
      summary: text("commands.automod.regexAdd", "Add a safe regex."),
      description: text(
        "commands.automod.regexAdd.description",
        "Stores a validated, bounded regular expression.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("args.name", "Pattern name."),
        },
        {
          name: "pattern",
          type: "string",
          required: true,
          rest: true,
          description: text("args.pattern", "Pattern source."),
        },
      ],
      handler: addRegex,
    },
    {
      path: ["automod", "test"],
      aliases: ["filter test"],
      summary: text("commands.automod.test", "Test automod."),
      description: text("commands.automod.test.description", "Reports matches without acting."),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "text",
          type: "string",
          required: true,
          rest: true,
          description: text("args.text", "Text to inspect."),
        },
      ],
      handler: test,
    },
  ],
  settings: [
    {
      key: "automod.exempt_staff",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.automod.exemptStaff", "Exempt staff"),
      help: text("settings.automod.exemptStaffHelp", "Skip members with Manage Messages."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "automod.violation_window_seconds",
      type: "number",
      schema: z.number().int().min(60).max(86400),
      defaultValue: 3600,
      label: text("settings.automod.window", "Violation window"),
      help: text("settings.automod.windowHelp", "Sliding escalation window in seconds."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    { name: "messageCreate", order: 0, handler: eventHandler },
    { name: "messageUpdate", order: 0, handler: eventHandler },
  ],
};
