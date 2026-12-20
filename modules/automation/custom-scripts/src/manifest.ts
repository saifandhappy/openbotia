import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { CustomScriptService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const CUSTOM_SCRIPT_SERVICE = "custom-scripts.service";

function service(context: CommandContext | EventContext): CustomScriptService {
  const value = context.services[CUSTOM_SCRIPT_SERVICE];
  if (!(value instanceof CustomScriptService)) {
    throw new Error("The custom-script service is not available.");
  }
  return value;
}

function target(context: CommandContext) {
  if (!context.guildId) {
    throw new Error("This command is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const customScriptsManifest: ModuleManifest = {
  id: "custom-scripts",
  name: text("modules.custom-scripts.name", "Custom scripts"),
  description: text(
    "modules.custom-scripts.description",
    "Reusable named script fragments with cycle-safe includes.",
  ),
  defaultEnabled: true,
  commands: [
    {
      path: ["cscript", "add"],
      summary: text("commands.cscript.add.summary", "Save a custom script."),
      description: text("commands.cscript.add.description", "Creates or replaces a named script."),
      arguments: [
        {
          name: "name",
          description: text("commands.cscript.name", "Lowercase script name."),
          type: "string",
          required: true,
          maxLength: 32,
        },
        {
          name: "script",
          description: text("commands.cscript.source", "Script source."),
          type: "string",
          required: true,
          rest: true,
          maxLength: 12_000,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const script = await service(context).save(
          target(context),
          context.actorId,
          String(context.args["name"] ?? ""),
          String(context.args["script"] ?? ""),
        );
        return {
          content: `Saved \`${script.name}\` at revision ${script.revision}.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["cscript", "edit"],
      summary: text("commands.cscript.edit.summary", "Replace a script."),
      description: text("commands.cscript.edit.description", "Updates a named script."),
      arguments: [
        {
          name: "name",
          description: text("commands.cscript.name", "Lowercase script name."),
          type: "string",
          required: true,
          maxLength: 32,
        },
        {
          name: "script",
          description: text("commands.cscript.source", "Replacement source."),
          type: "string",
          required: true,
          rest: true,
          maxLength: 12_000,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const existing = await service(context).view(
          target(context),
          String(context.args["name"] ?? ""),
        );
        const script = await service(context).save(
          target(context),
          context.actorId,
          existing.name,
          String(context.args["script"] ?? ""),
        );
        return {
          content: `Updated \`${script.name}\` to revision ${script.revision}.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["cscript", "remove"],
      summary: text("commands.cscript.remove.summary", "Remove a script."),
      description: text("commands.cscript.remove.description", "Deletes an unused script."),
      arguments: [
        {
          name: "name",
          description: text("commands.cscript.name", "Script name."),
          type: "string",
          required: true,
        },
      ],
      flags: [
        {
          name: "confirm",
          description: text("commands.cscript.confirm", "Remove even when the script is used."),
          type: "boolean",
          defaultValue: false,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        await service(context).remove(
          target(context),
          String(context.args["name"] ?? ""),
          context.flags["confirm"] === true,
        );
        return { content: "The custom script was removed.", ephemeral: true };
      },
    },
    {
      path: ["cscript", "list"],
      summary: text("commands.cscript.list.summary", "List custom scripts."),
      description: text("commands.cscript.list.description", "Shows names, lengths and revisions."),
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const scripts = await service(context).list(target(context));
        return {
          content:
            scripts
              .map(
                (script) =>
                  `- \`${script.name}\` — ${script.source.length} chars, r${script.revision}`,
              )
              .join("\n") || "No custom scripts are saved.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["cscript", "view"],
      summary: text("commands.cscript.view.summary", "View a script."),
      description: text("commands.cscript.view.description", "Shows a saved script's source."),
      arguments: [
        {
          name: "name",
          description: text("commands.cscript.name", "Script name."),
          type: "string",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const script = await service(context).view(
          target(context),
          String(context.args["name"] ?? ""),
        );
        return {
          content: `\`\`\`\n${script.source.replaceAll("```", "'''")}\n\`\`\``,
          ephemeral: true,
        };
      },
    },
    {
      path: ["cscript", "usage"],
      summary: text("commands.cscript.usage.summary", "Show script usage."),
      description: text(
        "commands.cscript.usage.description",
        "Lists features that include a script.",
      ),
      arguments: [
        {
          name: "name",
          description: text("commands.cscript.name", "Script name."),
          type: "string",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const usages = await service(context).usage(
          target(context),
          String(context.args["name"] ?? ""),
        );
        return {
          content:
            usages.map((usage) => `- ${usage.ownerType}: \`${usage.ownerId}\``).join("\n") ||
            "This script is not used.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["cscript", "test"],
      summary: text("commands.cscript.test.summary", "Preview a script."),
      description: text("commands.cscript.test.description", "Renders a script for the caller."),
      arguments: [
        {
          name: "name",
          description: text("commands.cscript.name", "Script name."),
          type: "string",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const rendered = await service(context).render(
          target(context),
          String(context.args["name"] ?? ""),
          { variables: { user: context.actorId } },
        );
        return {
          content: rendered.content ?? "[The script produced embeds or components.]",
          ephemeral: true,
        };
      },
    },
  ],
  settings: [
    {
      key: "custom-scripts.max_include_depth",
      type: "number",
      schema: z.number().int().min(1).max(12),
      defaultValue: 8,
      label: text("settings.custom-scripts.depth.label", "Maximum include depth"),
      help: text(
        "settings.custom-scripts.depth.help",
        "How deeply scripts may include each other.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  intents: ["Guilds"],
  permissions: [],
  retention: {
    category: "server-authored content",
    stores: "configuration",
    retention: "Retained until removed or the server data-retention window expires.",
  },
};
