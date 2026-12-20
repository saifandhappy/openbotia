import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { BoosterRoleService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const BOOSTER_ROLE_SERVICE = "booster-roles.service";

function service(context: CommandContext | EventContext): BoosterRoleService {
  const value = context.services[BOOSTER_ROLE_SERVICE];
  if (!(value instanceof BoosterRoleService)) {
    throw new Error("The booster-role service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const boosterRolesManifest: ModuleManifest = {
  id: "booster-roles",
  name: text("modules.booster-roles.name", "Booster roles"),
  description: text(
    "modules.booster-roles.description",
    "Cosmetic, permissionless personal roles for active boosters.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["boosterrole", "create"],
      summary: text("commands.boosterrole.create.summary", "Create your booster role."),
      description: text(
        "commands.boosterrole.create.description",
        "Creates one cosmetic role for a booster.",
      ),
      arguments: [
        {
          name: "name",
          description: text("commands.boosterrole.name", "Role name."),
          type: "string",
          required: true,
          rest: true,
          maxLength: 100,
        },
      ],
      flags: [
        {
          name: "colour",
          description: text("commands.boosterrole.colour", "Optional hex colour."),
          type: "string",
        },
      ],
      scope: "guild",
      botPermissions: ["manage_roles"],
      handler: async (context) => {
        const role = await service(context).create(
          target(context),
          context.actorId,
          String(context.args["name"] ?? ""),
          typeof context.flags["colour"] === "string" ? context.flags["colour"] : undefined,
        );
        return { content: `Created booster role <@&${role.roleId}>.`, ephemeral: true };
      },
    },
    {
      path: ["boosterrole", "rename"],
      summary: text("commands.boosterrole.rename.summary", "Rename your booster role."),
      description: text(
        "commands.boosterrole.rename.description",
        "Changes a personal role's name.",
      ),
      arguments: [
        {
          name: "name",
          description: text("commands.boosterrole.name", "New name."),
          type: "string",
          required: true,
          rest: true,
          maxLength: 100,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await service(context).rename(
          target(context),
          context.actorId,
          String(context.args["name"] ?? ""),
        );
        return { content: "Booster role renamed.", ephemeral: true };
      },
    },
    {
      path: ["boosterrole", "colour"],
      summary: text("commands.boosterrole.colour.summary", "Recolour your role."),
      description: text(
        "commands.boosterrole.colour.description",
        "Sets one colour or a two-colour gradient.",
      ),
      arguments: [
        {
          name: "first",
          description: text("commands.boosterrole.colour.first", "First hex colour."),
          type: "string",
          required: true,
        },
        {
          name: "second",
          description: text("commands.boosterrole.colour.second", "Optional gradient colour."),
          type: "string",
        },
      ],
      scope: "guild",
      handler: async (context) => {
        const colours = [String(context.args["first"] ?? "")];
        if (typeof context.args["second"] === "string") {
          colours.push(context.args["second"]);
        }
        await service(context).colour(target(context), context.actorId, colours);
        return { content: "Booster role colour updated.", ephemeral: true };
      },
    },
    {
      path: ["boosterrole", "share"],
      summary: text("commands.boosterrole.share.summary", "Share your booster role."),
      description: text(
        "commands.boosterrole.share.description",
        "Gives another member your cosmetic role.",
      ),
      arguments: [
        {
          name: "member",
          description: text("commands.boosterrole.member", "Member id."),
          type: "member",
          required: true,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await service(context).share(
          target(context),
          context.actorId,
          String(context.args["member"] ?? ""),
        );
        return { content: "Booster role shared.", ephemeral: true };
      },
    },
    {
      path: ["boosterrole", "unshare"],
      summary: text("commands.boosterrole.unshare.summary", "Remove a shared role."),
      description: text(
        "commands.boosterrole.unshare.description",
        "Removes your role from a member.",
      ),
      arguments: [
        {
          name: "member",
          description: text("commands.boosterrole.member", "Member id."),
          type: "member",
          required: true,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await service(context).unshare(
          target(context),
          context.actorId,
          String(context.args["member"] ?? ""),
        );
        return { content: "Booster role share removed.", ephemeral: true };
      },
    },
    {
      path: ["boosterrole", "delete"],
      summary: text("commands.boosterrole.delete.summary", "Delete your booster role."),
      description: text(
        "commands.boosterrole.delete.description",
        "Removes the role and every share.",
      ),
      scope: "guild",
      handler: async (context) => {
        await service(context).deleteOwned(target(context), context.actorId);
        return { content: "Booster role deleted.", ephemeral: true };
      },
    },
    {
      path: ["boosterrole", "list"],
      summary: text("commands.boosterrole.list.summary", "List booster roles."),
      description: text(
        "commands.boosterrole.list.description",
        "Shows roles, owners and grace state.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const roles = await service(context).list(target(context));
        return {
          content:
            roles
              .map(
                (role) =>
                  `- <@&${role.roleId}> — <@${role.ownerId}> (${role.shares.length} shares${
                    role.graceEndsAt ? `, expires ${role.graceEndsAt.toISOString()}` : ""
                  })`,
              )
              .join("\n") || "No booster roles exist.",
          ephemeral: true,
        };
      },
    },
  ],
  settings: [
    {
      key: "booster-roles.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.booster-roles.enabled.label", "Enable booster roles"),
      help: text("settings.booster-roles.enabled.help", "Allows current boosters to create roles."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "booster-roles.maximum_roles",
      type: "number",
      schema: z.number().int().min(1).max(200),
      defaultValue: 50,
      label: text("settings.booster-roles.roles.label", "Maximum personal roles"),
      help: text("settings.booster-roles.roles.help", "Configured cap inside the entitlement cap."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "booster-roles.maximum_shares",
      type: "number",
      schema: z.number().int().min(0).max(100),
      defaultValue: 0,
      label: text("settings.booster-roles.shares.label", "Maximum shares"),
      help: text("settings.booster-roles.shares.help", "Members who may share each booster role."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "booster-roles.grace_hours",
      type: "duration",
      schema: z.number().int().min(0).max(720),
      defaultValue: 24,
      label: text("settings.booster-roles.grace.label", "Boost-end grace"),
      help: text(
        "settings.booster-roles.grace.help",
        "Hours before an expired booster's role is removed.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "guild.member.boost.update",
      order: 500,
      handler: async (event, context) => {
        const update = event as { memberId?: string; boosting?: boolean };
        if (update.memberId && typeof update.boosting === "boolean") {
          await service(context).updateBoostState(
            target(context),
            update.memberId,
            update.boosting,
          );
        }
      },
    },
    {
      name: "role.permissions.update",
      order: 900,
      handler: async (event, context) => {
        const update = event as { roleId?: string };
        if (update.roleId) {
          await service(context).enforcePermissions(target(context), update.roleId);
        }
      },
    },
  ],
  intents: ["Guilds", "GuildMembers"],
  permissions: ["ManageRoles"],
  retention: {
    category: "role assignments",
    stores: "operational",
    retention: "Removed with the role; shares cascade when the owner role is deleted.",
  },
};
