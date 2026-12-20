import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import type { CommandPermissionService, IgnoredSource } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext | EventContext): CommandPermissionService {
  const value = context.services["commandPermissions"];
  if (!value) {
    throw new Error(
      "Command permission policy is unavailable because no repository is configured.",
    );
  }
  return value as CommandPermissionService;
}

function guild(context: CommandContext): string {
  if (!context.guildId) throw new Error("Command policy requires a server.");
  return context.guildId;
}

async function disable(context: CommandContext) {
  const operation = String(context.args["operation"] ?? "");
  if (operation === "list") {
    const entries = (await service(context).configuration(context.botId, guild(context))).disabled;
    return {
      content: entries.length
        ? entries
            .map((entry) => `${entry.target}${entry.channelId ? ` in <#${entry.channelId}>` : ""}`)
            .join("\n")
        : "No commands are disabled.",
      ephemeral: true,
    };
  }
  if (operation === "reset") {
    if (context.services["owner"] !== true && context.services["administrator"] !== true) {
      throw new Error("Only an administrator can reset all command policy entries.");
    }
    await service(context).reset(context.botId, guild(context));
    return { content: "All command policy entries were reset." };
  }
  const target = String(context.args["target"] ?? "");
  if (!["add", "remove"].includes(operation) || !target) {
    throw new Error("Use add/remove with a command target, or list/reset.");
  }
  if (operation === "add") {
    await service(context).disable(
      context.botId,
      guild(context),
      target,
      context.args["channel"] ? String(context.args["channel"]) : undefined,
      context.flags["module"] === true ? target : undefined,
    );
  } else {
    await service(context).enable(
      context.botId,
      guild(context),
      target,
      context.args["channel"] ? String(context.args["channel"]) : undefined,
    );
  }
  return { content: `${target} was ${operation === "add" ? "disabled" : "enabled"}.` };
}

async function restrict(context: CommandContext) {
  const operation = String(context.args["operation"] ?? "");
  const target = String(context.args["target"] ?? "");
  const roleId = String(context.args["role"] ?? "");
  if (operation === "list") {
    const entries = (await service(context).configuration(context.botId, guild(context)))
      .restrictions;
    return {
      content:
        entries.length === 0
          ? "No command restrictions are configured."
          : entries.map((entry) => `${entry.target}: <@&${entry.roleId}>`).join("\n"),
      ephemeral: true,
    };
  }
  if (operation === "add") {
    await service(context).restrict(context.botId, guild(context), target, roleId);
  } else if (operation === "remove") {
    await service(context).unrestrict(context.botId, guild(context), target, roleId);
  } else {
    throw new Error("Restriction operation must be add, remove or list.");
  }
  return { content: `${target} restriction ${operation === "add" ? "added" : "removed"}.` };
}

async function ignore(context: CommandContext) {
  const operation = String(context.args["operation"] ?? "add");
  if (operation === "list") {
    const entries = (await service(context).configuration(context.botId, guild(context))).ignored;
    return {
      content: entries.length
        ? entries.map((entry) => `${entry.kind}: ${entry.id}`).join("\n")
        : "No sources are ignored.",
      ephemeral: true,
    };
  }
  const kind = String(context.args["kind"] ?? "") as IgnoredSource["kind"];
  const id = String(context.args["id"] ?? "");
  if (!["member", "role", "channel"].includes(kind) || !id) {
    throw new Error("Choose a member, role or channel source.");
  }
  await service(context).setIgnored(
    context.botId,
    guild(context),
    { kind, id },
    operation === "add",
  );
  return { content: `Ignored source ${operation === "add" ? "added" : "removed"}.` };
}

async function botChannel(context: CommandContext) {
  const operation = String(context.args["operation"] ?? "set");
  if (operation === "clear") {
    await service(context).setBotChannels(context.botId, guild(context), []);
    return { content: "Command use is no longer limited to bot channels." };
  }
  const channels = String(context.args["channels"] ?? "")
    .split(/[\s,]+/u)
    .filter(Boolean);
  if (channels.length === 0) throw new Error("At least one channel is required.");
  await service(context).setBotChannels(context.botId, guild(context), channels);
  return { content: `Set ${channels.length} bot channel(s).` };
}

export const commandPermissionsManifest: ModuleManifest = {
  id: "command-permissions",
  name: text("modules.commandPermissions.name", "Command permissions"),
  description: text(
    "modules.commandPermissions.description",
    "Disable, restrict and scope commands per server.",
  ),
  defaultEnabled: true,
  retention: {
    category: "command policy",
    stores: "configuration",
    retention: "Retained with server configuration.",
  },
  commands: [
    {
      path: ["command-permissions", "disable"],
      aliases: ["disable"],
      summary: text("commands.disable.summary", "Disable or enable a command."),
      description: text(
        "commands.disable.description",
        "Changes a command or module's availability.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "operation",
          type: "string",
          required: true,
          choices: ["add", "remove", "list", "reset"],
          description: text("args.operation", "Policy operation."),
        },
        {
          name: "target",
          type: "string",
          description: text("args.target", "Command path or module."),
        },
        {
          name: "channel",
          type: "channel",
          description: text("args.channel", "Optional channel scope."),
        },
      ],
      flags: [
        {
          name: "module",
          type: "boolean",
          description: text("flags.module", "Treat the target as a module id."),
        },
      ],
      handler: disable,
    },
    {
      path: ["command-permissions", "restrict"],
      aliases: ["restrict"],
      summary: text("commands.restrict.summary", "Restrict a command to roles."),
      description: text("commands.restrict.description", "Adds or removes a role requirement."),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "operation",
          type: "string",
          required: true,
          choices: ["add", "remove", "list"],
          description: text("args.operation", "Policy operation."),
        },
        { name: "target", type: "string", description: text("args.target", "Command path.") },
        { name: "role", type: "role", description: text("args.role", "Required role.") },
      ],
      handler: restrict,
    },
    {
      path: ["command-permissions", "ignore"],
      aliases: ["ignore"],
      summary: text("commands.ignore.summary", "Ignore command sources."),
      description: text("commands.ignore.description", "Ignores a member, role or channel."),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "operation",
          type: "string",
          required: true,
          choices: ["add", "remove", "list"],
          description: text("args.operation", "Policy operation."),
        },
        {
          name: "kind",
          type: "string",
          choices: ["member", "role", "channel"],
          description: text("args.kind", "Source kind."),
        },
        { name: "id", type: "string", description: text("args.id", "Discord source id.") },
      ],
      handler: ignore,
    },
    {
      path: ["command-permissions", "botchannel"],
      aliases: ["botchannel"],
      summary: text("commands.botchannel.summary", "Set command channels."),
      description: text(
        "commands.botchannel.description",
        "Limits non-staff commands to chosen channels.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "operation",
          type: "string",
          required: true,
          choices: ["set", "clear"],
          description: text("args.operation", "Channel operation."),
        },
        {
          name: "channels",
          type: "string",
          rest: true,
          description: text("args.channels", "Channel ids."),
        },
      ],
      handler: botChannel,
    },
  ],
  settings: [
    {
      key: "command_permissions.administrators_bypass",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.commandPermissions.bypass", "Administrators bypass policy"),
      help: text(
        "settings.commandPermissions.bypassHelp",
        "Administrators bypass disable and role restrictions.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "command_permissions.reply_when_blocked",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.commandPermissions.reply", "Reply when blocked"),
      help: text(
        "settings.commandPermissions.replyHelp",
        "Tell a member why a command is blocked.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "guildRoleDelete",
      order: 20,
      handler: async (event, context) => {
        const roleId = (event as { id?: string })?.id;
        if (!context.guildId || !roleId) return;
        await service(context).cleanupRole(context.botId, context.guildId, roleId);
      },
    },
  ],
};
