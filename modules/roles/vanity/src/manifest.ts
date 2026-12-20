import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { VanityRewardService } from "./service.js";
import type { PresenceEvaluation } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const VANITY_SERVICE = "vanity.service";

function service(context: CommandContext | EventContext): VanityRewardService {
  const value = context.services[VANITY_SERVICE];
  if (!(value instanceof VanityRewardService)) {
    throw new Error("The vanity-reward service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const vanityManifest: ModuleManifest = {
  id: "vanity",
  name: text("modules.vanity.name", "Vanity and server-tag rewards"),
  description: text(
    "modules.vanity.description",
    "Safe cosmetic roles for advertising the server in a status or server tag.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["vanity", "set"],
      summary: text("commands.vanity.set.summary", "Set the status pattern."),
      description: text(
        "commands.vanity.set.description",
        "Sets text used for custom-status rewards.",
      ),
      arguments: [
        {
          name: "text",
          description: text("commands.vanity.text", "Text to match."),
          type: "string",
          required: true,
          rest: true,
          maxLength: 100,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        await service(context).setPattern(target(context), String(context.args["text"] ?? ""));
        return { content: "Vanity status pattern updated.", ephemeral: true };
      },
    },
    {
      path: ["vanity", "role", "add"],
      summary: text("commands.vanity.role.add.summary", "Add a vanity reward role."),
      description: text(
        "commands.vanity.role.add.description",
        "Awards a cosmetic role for matching a status.",
      ),
      arguments: [
        {
          name: "role",
          description: text("commands.vanity.role", "Role id."),
          type: "role",
          required: true,
        },
      ],
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        await service(context).addRole(
          target(context),
          "vanity",
          String(context.args["role"] ?? ""),
        );
        return { content: "Vanity reward role added.", ephemeral: true };
      },
    },
    {
      path: ["vanity", "strict"],
      summary: text("commands.vanity.strict.summary", "Toggle strict matching."),
      description: text("commands.vanity.strict.description", "Requires the exact status text."),
      arguments: [
        {
          name: "enabled",
          description: text("commands.vanity.strict.enabled", "Use exact matching."),
          type: "boolean",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        await service(context).setStrict(target(context), context.args["enabled"] === true);
        return { content: "Vanity matching mode updated.", ephemeral: true };
      },
    },
    {
      path: ["vanity", "list"],
      summary: text("commands.vanity.list.summary", "List rewarded members."),
      description: text(
        "commands.vanity.list.description",
        "Shows current vanity or server-tag matches.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const states = await service(context).list(target(context));
        return {
          content:
            states
              .map(
                (state) =>
                  `- <@${state.memberId}> (${[
                    state.vanityMatched ? "status" : "",
                    state.tagMatched ? "tag" : "",
                  ]
                    .filter(Boolean)
                    .join(", ")})`,
              )
              .join("\n") || "No members currently match.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["servertag", "role", "add"],
      summary: text("commands.servertag.role.add.summary", "Add a server-tag reward role."),
      description: text(
        "commands.servertag.role.add.description",
        "Awards a safe role to members wearing this server tag.",
      ),
      arguments: [
        {
          name: "role",
          description: text("commands.servertag.role", "Role id."),
          type: "role",
          required: true,
        },
      ],
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        await service(context).addRole(target(context), "tag", String(context.args["role"] ?? ""));
        return { content: "Server-tag reward role added.", ephemeral: true };
      },
    },
    {
      path: ["servertag", "sync"],
      summary: text("commands.servertag.sync.summary", "Re-check a member's rewards."),
      description: text(
        "commands.servertag.sync.description",
        "Reapplies the persisted match state.",
      ),
      arguments: [
        {
          name: "member",
          description: text("commands.servertag.member", "Member id."),
          type: "member",
          required: true,
        },
      ],
      permission: "administrator",
      scope: "guild",
      handler: async (context) => {
        await service(context).syncMember(target(context), String(context.args["member"] ?? ""));
        return { content: "Reward roles reconciled.", ephemeral: true };
      },
    },
  ],
  settings: [
    {
      key: "vanity.strict_matching",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.vanity.strict.label", "Strict status matching"),
      help: text(
        "settings.vanity.strict.help",
        "Requires exact rather than decorated status text.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "vanity.offline_grace_hours",
      type: "duration",
      schema: z.number().int().min(0).max(720),
      defaultValue: 12,
      label: text("settings.vanity.grace.label", "Offline grace period"),
      help: text(
        "settings.vanity.grace.help",
        "Hours before an offline member loses status rewards.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "vanity.thank_you_channel",
      type: "channel",
      schema: z.string().min(1).nullable(),
      defaultValue: null,
      label: text("settings.vanity.channel.label", "Thank-you channel"),
      help: text("settings.vanity.channel.help", "Channel for delayed vanity thank-you messages."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "presence.update",
      order: 500,
      handler: async (event, context) => {
        await service(context).evaluatePresence(target(context), event as PresenceEvaluation);
      },
    },
    {
      name: "user.server_tag.update",
      order: 600,
      handler: async (event, context) => {
        const update = event as {
          memberId?: string;
          tagGuildId?: string | null;
        };
        if (update.memberId && update.tagGuildId !== undefined) {
          await service(context).evaluateTag(target(context), update.memberId, update.tagGuildId);
        }
      },
    },
  ],
  intents: ["Guilds", "GuildMembers", "GuildPresences"],
  permissions: ["ManageRoles", "SendMessages"],
  retention: {
    category: "self-earned role state",
    stores: "operational",
    retention: "Stores match booleans only; custom status text and presence history are discarded.",
  },
};
