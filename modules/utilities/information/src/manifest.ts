import { z } from "zod";

import type {
  CommandContext,
  CommandRegistry,
  ModuleManifest,
  TextTranslator,
} from "@openbotia/core";

import type { InformationService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext): InformationService {
  const value = context.services["information"];
  if (!value) {
    throw new Error(
      "Information is unavailable because the Discord data provider is not configured.",
    );
  }
  return value as InformationService;
}

function guild(context: CommandContext): string {
  if (!context.guildId) throw new Error("This information command requires a server.");
  return context.guildId;
}

export const informationManifest: ModuleManifest = {
  id: "information",
  name: text("modules.information.name", "Information"),
  description: text(
    "modules.information.description",
    "Member, server, channel, role and bot lookups.",
  ),
  defaultEnabled: true,
  retention: {
    category: "information lookups",
    stores: "none",
    retention: "No information query results are persisted by this module.",
  },
  commands: [
    {
      path: ["information", "help"],
      aliases: ["help"],
      summary: text("commands.information.help", "Show command help."),
      description: text(
        "commands.information.help.description",
        "Generates help entries from the registered command definitions.",
      ),
      scope: "guild",
      arguments: [
        {
          name: "query",
          type: "string",
          rest: true,
          description: text("args.query", "Optional command or module."),
        },
      ],
      handler: async (context) => {
        const registry = context.services["commandRegistry"];
        const translator = context.services["translator"];
        if (!registry || !translator) {
          throw new Error(
            "Generated help is unavailable because the command registry or translator is not configured.",
          );
        }
        const query = String(context.args["query"] ?? "")
          .toLocaleLowerCase()
          .trim();
        const entries = (registry as CommandRegistry)
          .help(translator as TextTranslator, context.locale)
          .filter(
            (entry) =>
              !query ||
              entry.path === query ||
              entry.path.startsWith(`${query} `) ||
              entry.aliases.some((alias) => alias === query),
          );
        return {
          content:
            entries.length === 0
              ? `No registered command matches "${query}".`
              : entries
                  .slice(0, 20)
                  .map(
                    (entry) =>
                      `**${entry.path}** — ${entry.summary}\n\`${entry.usage}\`${
                        entry.permission ? ` · ${entry.permission}` : ""
                      }${entry.aliases.length ? ` · aliases: ${entry.aliases.join(", ")}` : ""}`,
                  )
                  .join("\n\n"),
          ephemeral: true,
        };
      },
    },
    {
      path: ["information", "user"],
      aliases: ["userinfo"],
      summary: text("commands.information.user", "Show user information."),
      description: text(
        "commands.information.user.description",
        "Shows public account, join and role facts.",
      ),
      scope: "both",
      cooldownMs: 3_000,
      arguments: [
        {
          name: "user",
          type: "user",
          description: text("args.user", "User to inspect; defaults to caller."),
        },
      ],
      handler: async (context) => ({
        content: await service(context).user(
          context.guildId,
          String(context.args["user"] ?? context.actorId),
        ),
        ephemeral: context.transport === "slash",
      }),
    },
    {
      path: ["information", "avatar"],
      aliases: ["avatar"],
      summary: text("commands.information.avatar", "Show an avatar."),
      description: text(
        "commands.information.avatar.description",
        "Links to Discord's full-size avatar CDN.",
      ),
      scope: "both",
      cooldownMs: 3_000,
      arguments: [
        { name: "user", type: "user", description: text("args.user", "User to inspect.") },
      ],
      handler: async (context) => ({
        content: await service(context).avatar(
          context.guildId,
          String(context.args["user"] ?? context.actorId),
        ),
      }),
    },
    {
      path: ["information", "server"],
      aliases: ["serverinfo"],
      summary: text("commands.information.server", "Show server information."),
      description: text(
        "commands.information.server.description",
        "Summarises the current Discord server.",
      ),
      scope: "guild",
      handler: async (context) => ({ content: await service(context).server(guild(context)) }),
    },
    {
      path: ["information", "role"],
      aliases: ["roleinfo"],
      summary: text("commands.information.role", "Show role information."),
      description: text(
        "commands.information.role.description",
        "Shows role settings and permission facts.",
      ),
      scope: "guild",
      arguments: [
        {
          name: "role",
          type: "role",
          required: true,
          description: text("args.role", "Role to inspect."),
        },
      ],
      handler: async (context) => ({
        content: await service(context).role(guild(context), String(context.args["role"] ?? "")),
      }),
    },
    {
      path: ["information", "roles"],
      aliases: ["roles"],
      summary: text("commands.information.roles", "List roles."),
      description: text(
        "commands.information.roles.description",
        "Lists roles in a cached, paged view.",
      ),
      scope: "guild",
      arguments: [
        { name: "page", type: "number", min: 1, description: text("args.page", "Page number.") },
      ],
      handler: async (context) => ({
        content: await service(context).roles(guild(context), Number(context.args["page"] ?? 1)),
      }),
    },
    {
      path: ["information", "channel"],
      aliases: ["channelinfo"],
      summary: text("commands.information.channel", "Show channel information."),
      description: text(
        "commands.information.channel.description",
        "Shows public channel metadata.",
      ),
      scope: "guild",
      arguments: [
        {
          name: "channel",
          type: "channel",
          description: text("args.channel", "Channel to inspect."),
        },
      ],
      handler: async (context) => ({
        content: await service(context).channel(
          guild(context),
          String(context.args["channel"] ?? context.channelId ?? ""),
        ),
      }),
    },
    {
      path: ["information", "permissions"],
      aliases: ["permissions view"],
      summary: text("commands.information.permissions", "Explain permissions."),
      description: text(
        "commands.information.permissions.description",
        "Shows real and fake permission sources.",
      ),
      scope: "guild",
      arguments: [
        { name: "member", type: "member", description: text("args.member", "Member to inspect.") },
        {
          name: "channel",
          type: "channel",
          description: text("args.channel", "Optional channel context."),
        },
      ],
      handler: async (context) => ({
        content: await service(context).permissions(
          guild(context),
          String(context.args["member"] ?? context.actorId),
          context.args["channel"] ? String(context.args["channel"]) : undefined,
        ),
        ephemeral: true,
      }),
    },
    {
      path: ["information", "bans"],
      aliases: ["bans"],
      summary: text("commands.information.bans", "Page the ban list."),
      description: text("commands.information.bans.description", "Lists one safe page of bans."),
      scope: "guild",
      permission: "ban_members",
      arguments: [
        { name: "cursor", type: "string", description: text("args.cursor", "Next-page cursor.") },
      ],
      handler: async (context) => ({
        content: (
          await service(context).bans(
            guild(context),
            context.args["cursor"] ? String(context.args["cursor"]) : undefined,
          )
        ).content,
        ephemeral: true,
      }),
    },
    {
      path: ["information", "bot"],
      aliases: ["botinfo"],
      summary: text("commands.information.bot", "Show bot information."),
      description: text(
        "commands.information.bot.description",
        "Shows version, uptime, shard and source.",
      ),
      scope: "both",
      handler: async (context) => ({ content: await service(context).bot() }),
    },
    {
      path: ["information", "ping"],
      summary: text("commands.information.ping", "Check bot latency."),
      description: text(
        "commands.information.ping.description",
        "Reports gateway latency when supplied by the runtime.",
      ),
      scope: "both",
      handler: async (context) => {
        const latency = context.services["latency"];
        if (typeof latency !== "number") {
          throw new Error("Gateway latency is unavailable from the current runtime.");
        }
        return { content: `Gateway latency: ${latency} ms.` };
      },
    },
    {
      path: ["information", "devices"],
      aliases: ["devices"],
      summary: text("commands.information.devices", "Show device presence."),
      description: text(
        "commands.information.devices.description",
        "Reports presence only when the worker is enabled.",
      ),
      scope: "guild",
      arguments: [
        { name: "member", type: "member", description: text("args.member", "Member to inspect.") },
      ],
      handler: async (context) => ({
        content: await service(context).devices(
          guild(context),
          String(context.args["member"] ?? context.actorId),
        ),
        ephemeral: true,
      }),
    },
    {
      path: ["information", "bug"],
      aliases: ["bug"],
      summary: text("commands.information.bug", "Report a bug."),
      description: text(
        "commands.information.bug.description",
        "Sends a rate-limited report to the operator.",
      ),
      scope: "both",
      cooldownMs: 60_000,
      arguments: [
        {
          name: "description",
          type: "string",
          required: true,
          minLength: 10,
          maxLength: 2000,
          rest: true,
          description: text("args.description", "Bug report."),
        },
      ],
      handler: async (context) => ({
        content: await service(context).reportBug(
          context.actorId,
          String(context.args["description"] ?? ""),
          context.guildId,
          typeof context.services["shardId"] === "number" ? context.services["shardId"] : undefined,
        ),
        ephemeral: true,
      }),
    },
  ],
  settings: [
    {
      key: "information.support_link",
      type: "url",
      schema: z.string().url().or(z.literal("")),
      defaultValue: "",
      label: text("settings.information.support", "Support link"),
      help: text("settings.information.supportHelp", "Operator-provided support server URL."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [],
};
