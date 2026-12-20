import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface TagCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["tags"] as TagCommandService | undefined;
  if (!service) {
    return {
      content:
        "Tags are unavailable: persistence, scripting, and the Discord message service are not configured.",
      ephemeral: true,
    };
  }
  return service.execute(operation, context);
}

function definition(
  path: CommandDefinition["path"],
  summary: string,
  permission?: string,
  withInput = false,
  aliases?: readonly string[],
): CommandDefinition {
  return {
    path,
    ...(aliases ? { aliases } : {}),
    summary: text(`commands.${path.join(".")}.summary`, summary),
    description: text(`commands.${path.join(".")}.description`, summary),
    scope: "guild",
    ...(permission !== undefined ? { permission } : {}),
    ...(withInput
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.tag.input", "Operation arguments."),
              type: "string",
              required: true,
              rest: true,
            } as const,
          ],
        }
      : {}),
    handler: (context) => command(path.join("."), context),
  };
}

export const tagsManifest: ModuleManifest = {
  id: "tags",
  name: text("modules.tags.name", "Tags"),
  description: text("modules.tags.description", "Browse and publish named server scripts."),
  defaultEnabled: true,
  intents: ["guild_messages", "message_content"],
  permissions: ["send_messages", "embed_links", "manage_messages"],
  retention: {
    category: "server-authored tags, aliases, access restrictions, and aggregate use counts",
    stores: "configuration",
    retention: "Retained until deleted; removed with server data.",
  },
  commands: [
    definition(["tag", "post"], "Post a named tag.", undefined, true, ["tag"]),
    definition(["tag", "add"], "Create a tag.", "manage_messages", true),
    definition(["tag", "edit"], "Edit a tag.", undefined, true),
    definition(["tag", "remove"], "Remove a tag.", undefined, true),
    definition(["tag", "alias"], "Add a tag alias.", undefined, true),
    definition(["tag", "list"], "List tags."),
    definition(["tag", "search"], "Search tags.", undefined, true),
    definition(["tag", "info"], "Show tag information.", undefined, true),
    definition(["tag", "raw"], "Show a tag script.", undefined, true),
    definition(["tag", "transfer"], "Transfer tag ownership.", undefined, true),
    definition(["tag", "restrict"], "Restrict a tag to a role.", "manage_messages", true),
  ],
  settings: [
    {
      key: "tags.max",
      type: "number",
      schema: z.number().int().min(0).max(10_000),
      defaultValue: 250,
      label: text("settings.tags.max.label", "Maximum tags"),
      help: text("settings.tags.max.help", "Maximum named tags in a server."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "tags.can_ping_roles",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.tags.pings.label", "Tags may ping roles"),
      help: text(
        "settings.tags.pings.help",
        "Permissions are rechecked when a tag is saved and used.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
