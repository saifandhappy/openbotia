import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import type { FakePermissionService } from "./service.js";
import { FAKE_PERMISSION_KEYS } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext | EventContext): FakePermissionService {
  const value = context.services["fakePermissions"];
  if (!value) {
    throw new Error("Fake permissions are unavailable because no grant repository is configured.");
  }
  return value as FakePermissionService;
}

function requireGuild(context: CommandContext): string {
  if (!context.guildId) throw new Error("Fake permissions require a server.");
  return context.guildId;
}

function requireSpecialGate(context: CommandContext): void {
  if (context.services["owner"] !== true && context.services["antinukeAdmin"] !== true) {
    throw new Error(
      "Only the server owner or an antinuke administrator may change fake permissions.",
    );
  }
}

async function add(context: CommandContext) {
  requireSpecialGate(context);
  const permissions = await service(context).grant(
    context.botId,
    requireGuild(context),
    String(context.args["role"] ?? ""),
    String(context.args["permissions"] ?? ""),
    context.actorId,
    context.flags["confirm"] === true,
  );
  return { content: `Granted ${permissions.join(", ")} to the role.`, ephemeral: true };
}

async function remove(context: CommandContext) {
  requireSpecialGate(context);
  const permissions = await service(context).revoke(
    context.botId,
    requireGuild(context),
    String(context.args["role"] ?? ""),
    String(context.args["permissions"] ?? ""),
  );
  return { content: `Removed ${permissions.join(", ")} from the role.`, ephemeral: true };
}

async function list(context: CommandContext) {
  const grants = await service(context).list(
    context.botId,
    requireGuild(context),
    context.args["role"] ? String(context.args["role"]) : undefined,
  );
  return {
    content:
      grants.length === 0
        ? "No fake permissions are configured."
        : grants
            .slice(0, 50)
            .map((grant) => `<@&${grant.roleId}>: \`${grant.permission}\` by <@${grant.grantedBy}>`)
            .join("\n"),
    ephemeral: true,
  };
}

export const fakePermissionsManifest: ModuleManifest = {
  id: "fake-permissions",
  name: text("modules.fakePermissions.name", "Fake permissions"),
  description: text(
    "modules.fakePermissions.description",
    "Grant selected bot-command permissions without granting Discord permissions.",
  ),
  defaultEnabled: true,
  retention: {
    category: "permission grants",
    stores: "configuration",
    retention: "Retained with server configuration until removed or the role is deleted.",
  },
  commands: [
    {
      path: ["fake-permissions", "add"],
      aliases: ["fakepermissions add", "fp add"],
      summary: text("commands.fp.add", "Grant fake permissions."),
      description: text(
        "commands.fp.add.description",
        "Grants command-only permission keys to a role.",
      ),
      scope: "guild",
      arguments: [
        {
          name: "role",
          type: "role",
          required: true,
          description: text("args.role", "Role to grant."),
        },
        {
          name: "permissions",
          type: "string",
          required: true,
          rest: true,
          description: text("args.permissions", "Space-separated permission keys."),
        },
      ],
      flags: [
        {
          name: "confirm",
          type: "boolean",
          description: text("flags.confirm", "Confirm dangerous grants."),
        },
      ],
      handler: add,
    },
    {
      path: ["fake-permissions", "remove"],
      aliases: ["fakepermissions remove", "fp remove"],
      summary: text("commands.fp.remove", "Remove fake permissions."),
      description: text("commands.fp.remove.description", "Revokes keys from one role."),
      scope: "guild",
      arguments: [
        {
          name: "role",
          type: "role",
          required: true,
          description: text("args.role", "Role to edit."),
        },
        {
          name: "permissions",
          type: "string",
          required: true,
          rest: true,
          description: text("args.permissions", "Permission keys to remove."),
        },
      ],
      handler: remove,
    },
    {
      path: ["fake-permissions", "list"],
      aliases: ["fakepermissions list", "fp list"],
      summary: text("commands.fp.list", "List fake permissions."),
      description: text("commands.fp.list.description", "Shows grants for all roles or one role."),
      scope: "guild",
      permission: "manage_server",
      arguments: [{ name: "role", type: "role", description: text("args.role", "Optional role.") }],
      handler: list,
    },
    {
      path: ["fake-permissions", "keys"],
      aliases: ["fakepermissions keys", "fp keys"],
      summary: text("commands.fp.keys", "List valid keys."),
      description: text("commands.fp.keys.description", "Lists supported permission names."),
      scope: "guild",
      handler: async () => ({ content: FAKE_PERMISSION_KEYS.join(", "), ephemeral: true }),
    },
    {
      path: ["fake-permissions", "reset"],
      aliases: ["fakepermissions reset", "fp reset"],
      summary: text("commands.fp.reset", "Reset all grants."),
      description: text("commands.fp.reset.description", "Removes every fake permission grant."),
      scope: "guild",
      handler: async (context) => {
        requireSpecialGate(context);
        if (context.services["owner"] !== true)
          throw new Error("Only the server owner can reset all grants.");
        await service(context).reset(context.botId, requireGuild(context));
        return { content: "All fake permission grants were removed." };
      },
    },
  ],
  settings: [
    {
      key: "fakepermissions.roles.max",
      type: "number",
      schema: z.number().int().min(1).max(250),
      defaultValue: 50,
      label: text("settings.fakepermissions.maxRoles", "Role grant limit"),
      help: text("settings.fakepermissions.maxRolesHelp", "Maximum roles with fake permissions."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "guildRoleDelete",
      order: 10,
      handler: async (event, context) => {
        const roleId = (event as { id?: string } | undefined)?.id;
        if (!context.guildId || !roleId) return;
        await service(context).removeDeletedRole(context.botId, context.guildId, roleId);
      },
    },
  ],
};
