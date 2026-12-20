import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { RolePanelService } from "./service.js";
import type { RoleComponentEvent, RoleMenuEvent, RoleMode, RoleReactionEvent } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const ROLE_PANEL_SERVICE = "reaction-roles.service";

function service(context: CommandContext | EventContext): RolePanelService {
  const value = context.services[ROLE_PANEL_SERVICE];
  if (!(value instanceof RolePanelService)) {
    throw new Error("The reaction/button-role service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const reactionRolesManifest: ModuleManifest = {
  id: "reaction-roles",
  name: text("modules.reaction-roles.name", "Reaction and button roles"),
  description: text(
    "modules.reaction-roles.description",
    "Durable role reactions, buttons and select menus with safety gates.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["reactionrole", "add"],
      summary: text("commands.reactionrole.add.summary", "Bind a reaction to a role."),
      description: text(
        "commands.reactionrole.add.description",
        "Adds a safe self-assignable role binding.",
      ),
      arguments: [
        {
          name: "channel",
          description: text("commands.reactionrole.channel", "Message channel."),
          type: "channel",
          required: true,
        },
        {
          name: "message",
          description: text("commands.reactionrole.message", "Message id."),
          type: "string",
          required: true,
        },
        {
          name: "emoji",
          description: text("commands.reactionrole.emoji", "Reaction emoji."),
          type: "string",
          required: true,
        },
        {
          name: "role",
          description: text("commands.reactionrole.role", "Role id."),
          type: "role",
          required: true,
        },
      ],
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        const binding = await service(context).addReaction(target(context), {
          channelId: String(context.args["channel"] ?? ""),
          messageId: String(context.args["message"] ?? ""),
          emoji: String(context.args["emoji"] ?? ""),
          roleId: String(context.args["role"] ?? ""),
        });
        return {
          content:
            binding.status === "paused"
              ? "Binding saved but paused at the entitlement limit."
              : "Reaction role added.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["reactionrole", "mode"],
      summary: text("commands.reactionrole.mode.summary", "Set a message's role mode."),
      description: text(
        "commands.reactionrole.mode.description",
        "Controls normal, unique, verify, drop or reversed behaviour.",
      ),
      arguments: [
        {
          name: "message",
          description: text("commands.reactionrole.message", "Message id."),
          type: "string",
          required: true,
        },
        {
          name: "mode",
          description: text("commands.reactionrole.mode", "Reaction mode."),
          type: "string",
          required: true,
          choices: ["normal", "unique", "verify", "drop", "reversed"],
        },
      ],
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        await service(context).setMode(
          target(context),
          String(context.args["message"] ?? ""),
          String(context.args["mode"]) as RoleMode,
        );
        return { content: "Reaction role mode updated.", ephemeral: true };
      },
    },
    {
      path: ["buttonrole", "add"],
      summary: text("commands.buttonrole.add.summary", "Add a role button."),
      description: text(
        "commands.buttonrole.add.description",
        "Attaches a durable component to a bot message.",
      ),
      arguments: [
        {
          name: "channel",
          description: text("commands.buttonrole.channel", "Message channel."),
          type: "channel",
          required: true,
        },
        {
          name: "message",
          description: text("commands.buttonrole.message", "Message id."),
          type: "string",
          required: true,
        },
        {
          name: "role",
          description: text("commands.buttonrole.role", "Role id."),
          type: "role",
          required: true,
        },
        {
          name: "label",
          description: text("commands.buttonrole.label", "Button label."),
          type: "string",
          required: true,
          maxLength: 80,
        },
      ],
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        const binding = await service(context).addButton(target(context), {
          channelId: String(context.args["channel"] ?? ""),
          messageId: String(context.args["message"] ?? ""),
          roleId: String(context.args["role"] ?? ""),
          label: String(context.args["label"] ?? ""),
        });
        return {
          content: `Role button saved (${binding.status}, component \`${binding.componentId}\`).`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["rolemenu", "option", "add"],
      summary: text("commands.rolemenu.option.add.summary", "Add a role menu option."),
      description: text(
        "commands.rolemenu.option.add.description",
        "Adds one safe role to a select menu.",
      ),
      arguments: [
        {
          name: "channel",
          description: text("commands.rolemenu.channel", "Message channel."),
          type: "channel",
          required: true,
        },
        {
          name: "message",
          description: text("commands.rolemenu.message", "Message id."),
          type: "string",
          required: true,
        },
        {
          name: "role",
          description: text("commands.rolemenu.role", "Role id."),
          type: "role",
          required: true,
        },
        {
          name: "label",
          description: text("commands.rolemenu.label", "Option label."),
          type: "string",
          required: true,
          maxLength: 80,
        },
      ],
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        await service(context).addMenuOption(target(context), {
          channelId: String(context.args["channel"] ?? ""),
          messageId: String(context.args["message"] ?? ""),
          roleId: String(context.args["role"] ?? ""),
          label: String(context.args["label"] ?? ""),
        });
        return { content: "Role menu option added.", ephemeral: true };
      },
    },
    {
      path: ["buttonrole", "panels", "list"],
      aliases: ["rolepanels", "list"],
      summary: text("commands.rolepanels.list.summary", "List role bindings."),
      description: text(
        "commands.rolepanels.list.description",
        "Shows active and paused role bindings.",
      ),
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        const bindings = await service(context).list(target(context));
        return {
          content:
            bindings
              .map(
                (binding) =>
                  `- \`${binding.id}\` ${binding.kind} <@&${binding.roleId}> on \`${binding.messageId}\` (${binding.status})`,
              )
              .join("\n") || "No role bindings exist.",
          ephemeral: true,
        };
      },
    },
  ],
  settings: [
    {
      key: "reaction-roles.require_screening",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.reaction-roles.screening.label", "Require membership screening"),
      help: text(
        "settings.reaction-roles.screening.help",
        "Blocks role selection before onboarding completes.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "reaction-roles.debounce_ms",
      type: "number",
      schema: z.number().int().min(0).max(30_000),
      defaultValue: 1_000,
      label: text("settings.reaction-roles.debounce.label", "Reaction debounce"),
      help: text(
        "settings.reaction-roles.debounce.help",
        "Final state wins during rapid reaction changes.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "message.reaction.add",
      order: 600,
      handler: async (event, context) => {
        await service(context).handleReaction(target(context), {
          ...(event as Omit<RoleReactionEvent, "added">),
          added: true,
        });
      },
    },
    {
      name: "message.reaction.remove",
      order: 600,
      handler: async (event, context) => {
        await service(context).handleReaction(target(context), {
          ...(event as Omit<RoleReactionEvent, "added">),
          added: false,
        });
      },
    },
    {
      name: "interaction.role.button",
      order: 600,
      handler: async (event, context) => {
        await service(context).handleButton(target(context), event as RoleComponentEvent);
      },
    },
    {
      name: "interaction.role.menu",
      order: 600,
      handler: async (event, context) => {
        await service(context).handleMenu(target(context), event as RoleMenuEvent);
      },
    },
    {
      name: "role.dangerous.update",
      order: 900,
      handler: async (event, context) => {
        const update = event as { roleId?: string };
        if (update.roleId) {
          await service(context).pauseRoleBindings(
            target(context),
            update.roleId,
            "role gained dangerous permissions",
          );
        }
      },
    },
    {
      name: "message.delete",
      order: 800,
      handler: async (event, context) => {
        const deleted = event as { messageId?: string };
        if (deleted.messageId) {
          await service(context).clearMessage(target(context), deleted.messageId);
        }
      },
    },
  ],
  intents: ["Guilds", "GuildMembers", "GuildMessageReactions"],
  permissions: ["ManageRoles", "AddReactions", "ReadMessageHistory"],
  retention: {
    category: "role configuration",
    stores: "configuration",
    retention: "Bindings persist until removed; paused entries are retained.",
  },
};
