import { z } from "zod";

import { parseDuration } from "@openbotia/core";
import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import type { AutoRoleFilter, AutoRoleJoin, AutoRoleService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext | EventContext): AutoRoleService {
  const value = context.services["autoRoles"];
  if (!value) {
    throw new Error("Auto roles are unavailable because no Discord role adapter is configured.");
  }
  return value as AutoRoleService;
}

function guild(context: CommandContext): string {
  if (!context.guildId) throw new Error("Auto roles require a server.");
  return context.guildId;
}

async function add(context: CommandContext) {
  const botRank = context.services["botRoleRank"];
  const actorRank = context.services["actorRoleRank"];
  if (typeof actorRank !== "number" || typeof botRank !== "number") {
    throw new Error("The bot role hierarchy is unavailable; refusing to configure the role.");
  }
  const filter = (
    context.flags["bots"] ? "bots" : context.flags["humans"] ? "humans" : "all"
  ) as AutoRoleFilter;
  await service(context).add(
    context.botId,
    guild(context),
    String(context.args["role"] ?? ""),
    filter,
    context.flags["delay"] ? parseDuration(String(context.flags["delay"])) : 0,
    Math.min(actorRank, botRank),
  );
  return { content: "Auto role saved." };
}

async function list(context: CommandContext) {
  const config = await service(context).configuration(context.botId, guild(context));
  return {
    content:
      config.roles.length === 0
        ? "No auto roles are configured."
        : config.roles
            .map(
              (entry) =>
                `<@&${entry.roleId}>: ${entry.filter}${
                  entry.delayMs ? ` after ${entry.delayMs} ms` : ""
                }${entry.paused ? " (paused)" : ""}`,
            )
            .join("\n"),
    ephemeral: true,
  };
}

async function memberEvent(event: unknown, context: EventContext) {
  if (!context.guildId) return;
  const value = event as {
    memberId?: string;
    isBot?: boolean;
    verified?: boolean;
    occurredAt?: string | Date;
    roleIds?: string[];
    left?: boolean;
  };
  if (!value.memberId) throw new Error("Auto roles received an incomplete Discord member event.");
  if (value.left) {
    await service(context).onLeave(
      context.botId,
      context.guildId,
      value.memberId,
      value.roleIds ?? [],
    );
    return;
  }
  const join: AutoRoleJoin = {
    guildId: context.guildId,
    memberId: value.memberId,
    isBot: value.isBot ?? false,
    verified: value.verified ?? false,
    occurredAt: value.occurredAt ? new Date(value.occurredAt) : new Date(),
  };
  await service(context).onJoin(context.botId, join);
}

export const autoRolesManifest: ModuleManifest = {
  id: "auto-roles",
  name: text("modules.autoRoles.name", "Auto roles"),
  description: text(
    "modules.autoRoles.description",
    "Safe role assignment for joins and sticky-role restoration.",
  ),
  defaultEnabled: true,
  intents: ["GuildMembers"],
  permissions: ["ManageRoles"],
  retention: {
    category: "sticky role snapshots",
    stores: "operational",
    retention: "Sticky role snapshots expire after 30 days; auto-role configuration persists.",
  },
  commands: [
    {
      path: ["autorole", "add"],
      summary: text("commands.autorole.add", "Add an auto role."),
      description: text(
        "commands.autorole.add.description",
        "Adds a safe role for humans, bots or all members.",
      ),
      scope: "guild",
      permission: "manage_roles",
      botPermissions: ["manage_roles"],
      arguments: [
        {
          name: "role",
          type: "role",
          required: true,
          description: text("args.role", "Role to assign."),
        },
      ],
      flags: [
        { name: "humans", type: "boolean", description: text("flags.humans", "Humans only.") },
        { name: "bots", type: "boolean", description: text("flags.bots", "Bots only.") },
        { name: "delay", type: "string", description: text("flags.delay", "Assignment delay.") },
      ],
      handler: add,
    },
    {
      path: ["autorole", "remove"],
      summary: text("commands.autorole.remove", "Remove an auto role."),
      description: text(
        "commands.autorole.remove.description",
        "Stops future assignment; existing members keep it.",
      ),
      scope: "guild",
      permission: "manage_roles",
      arguments: [
        {
          name: "role",
          type: "role",
          required: true,
          description: text("args.role", "Role to remove."),
        },
      ],
      handler: async (context) => {
        await service(context).remove(
          context.botId,
          guild(context),
          String(context.args["role"] ?? ""),
        );
        return { content: "Auto role removed. Existing members keep the role." };
      },
    },
    {
      path: ["autorole", "list"],
      summary: text("commands.autorole.list", "List auto roles."),
      description: text(
        "commands.autorole.list.description",
        "Shows role filters, delays and paused entries.",
      ),
      scope: "guild",
      permission: "manage_roles",
      handler: list,
    },
    {
      path: ["autorole", "clear"],
      summary: text("commands.autorole.clear", "Clear auto roles."),
      description: text("commands.autorole.clear.description", "Removes every auto-role entry."),
      scope: "guild",
      permission: "administrator",
      handler: async (context) => {
        await service(context).clear(context.botId, guild(context));
        return { content: "All auto roles were removed." };
      },
    },
  ],
  settings: [
    {
      key: "autoroles.wait_verification",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.autoroles.verification", "Wait for verification"),
      help: text(
        "settings.autoroles.verificationHelp",
        "Delay role assignment until membership verification.",
      ),
      scope: "guild",
      permission: "manage_roles",
    },
    {
      key: "autoroles.sticky",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.autoroles.sticky", "Sticky roles"),
      help: text("settings.autoroles.stickyHelp", "Restore safe roles after a member rejoins."),
      scope: "guild",
      permission: "manage_roles",
    },
    {
      key: "autoroles.mandatory_restore",
      type: "roles",
      schema: z.array(z.string().regex(/^\d+$/u)).max(25),
      defaultValue: [],
      label: text("settings.autoroles.mandatory", "Always restored punishment roles"),
      help: text(
        "settings.autoroles.mandatoryHelp",
        "Roles such as jailed or mute roles that survive a leave and rejoin.",
      ),
      scope: "guild",
      permission: "manage_roles",
    },
  ],
  events: [
    { name: "guildMemberAdd", order: 40, handler: memberEvent },
    {
      name: "guildMemberRemove",
      order: 40,
      handler: (event, context) => memberEvent({ ...(event as object), left: true }, context),
    },
  ],
};
