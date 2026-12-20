import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import type { CommandAliasService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext): CommandAliasService {
  const value = context.services["commandAliases"];
  if (!value) {
    throw new Error("Command aliases are unavailable because no command catalogue is configured.");
  }
  return value as CommandAliasService;
}

function guild(context: CommandContext): string {
  if (!context.guildId) throw new Error("Command aliases require a server.");
  return context.guildId;
}

async function add(context: CommandContext) {
  const alias = await service(context).add(
    context.botId,
    guild(context),
    String(context.args["shortcut"] ?? ""),
    String(context.args["command"] ?? ""),
    String(context.args["preset"] ?? ""),
    context.actorId,
  );
  return {
    content: `Alias \`${alias.shortcut}\` now expands to \`${alias.targetPath}${
      alias.presetArguments.length ? ` ${alias.presetArguments.join(" ")}` : ""
    }\`.`,
    ephemeral: true,
  };
}

async function remove(context: CommandContext) {
  await service(context).remove(
    context.botId,
    guild(context),
    String(context.args["shortcut"] ?? ""),
  );
  return { content: "Alias removed.", ephemeral: true };
}

async function list(context: CommandContext) {
  const aliases = await service(context).list(context.botId, guild(context));
  return {
    content:
      aliases.length === 0
        ? "No server aliases are configured."
        : aliases
            .slice(0, 50)
            .map(
              (alias) =>
                `\`${alias.shortcut}\` → \`${alias.targetPath} ${alias.presetArguments.join(" ")}\`${
                  alias.commandExists ? "" : " (removed command)"
                }`,
            )
            .join("\n"),
    ephemeral: true,
  };
}

async function view(context: CommandContext) {
  const alias = await service(context).view(
    context.botId,
    guild(context),
    String(context.args["shortcut"] ?? ""),
  );
  if (!alias) return { content: "Alias not found.", ephemeral: true };
  return {
    content: `${alias.targetPath} ${alias.presetArguments.join(" ")}${
      alias.commandExists ? "" : "\nWarning: the target command no longer exists."
    }`,
    ephemeral: true,
  };
}

export const commandAliasesManifest: ModuleManifest = {
  id: "command-aliases",
  name: text("modules.commandAliases.name", "Command aliases"),
  description: text(
    "modules.commandAliases.description",
    "Create safe server-specific shortcuts for built-in commands.",
  ),
  defaultEnabled: true,
  retention: {
    category: "command aliases",
    stores: "configuration",
    retention: "Retained with server configuration.",
  },
  commands: [
    {
      path: ["aliases", "add"],
      aliases: ["alias add"],
      summary: text("commands.alias.add", "Add a command alias."),
      description: text(
        "commands.alias.add.description",
        "Maps a shortcut to an existing command and presets.",
      ),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "shortcut",
          type: "string",
          required: true,
          description: text("args.shortcut", "One-word shortcut."),
        },
        {
          name: "command",
          type: "string",
          required: true,
          description: text("args.command", "Quoted command path."),
        },
        {
          name: "preset",
          type: "string",
          rest: true,
          description: text("args.preset", "Preset arguments and flags."),
        },
      ],
      handler: add,
    },
    {
      path: ["aliases", "remove"],
      aliases: ["alias remove"],
      summary: text("commands.alias.remove", "Remove an alias."),
      description: text("commands.alias.remove.description", "Deletes one server alias."),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "shortcut",
          type: "string",
          required: true,
          description: text("args.shortcut", "Shortcut to remove."),
        },
      ],
      handler: remove,
    },
    {
      path: ["aliases", "list"],
      aliases: ["alias list"],
      summary: text("commands.alias.list", "List aliases."),
      description: text("commands.alias.list.description", "Shows aliases and invalid targets."),
      scope: "guild",
      permission: "manage_server",
      handler: list,
    },
    {
      path: ["aliases", "view"],
      aliases: ["alias view"],
      summary: text("commands.alias.view", "View an alias."),
      description: text("commands.alias.view.description", "Shows a shortcut's expansion."),
      scope: "guild",
      permission: "manage_server",
      arguments: [
        {
          name: "shortcut",
          type: "string",
          required: true,
          description: text("args.shortcut", "Shortcut to inspect."),
        },
      ],
      handler: view,
    },
    {
      path: ["aliases", "reset"],
      aliases: ["alias reset"],
      summary: text("commands.alias.reset", "Reset aliases."),
      description: text("commands.alias.reset.description", "Removes all server aliases."),
      scope: "guild",
      permission: "administrator",
      handler: async (context) => {
        await service(context).reset(context.botId, guild(context));
        return { content: "All server aliases were removed." };
      },
    },
  ],
  settings: [
    {
      key: "aliases.max",
      type: "number",
      schema: z.number().int().min(1).max(500),
      defaultValue: 100,
      label: text("settings.aliases.max", "Alias limit"),
      help: text("settings.aliases.maxHelp", "Maximum custom aliases per server."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
