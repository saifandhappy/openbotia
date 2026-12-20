import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface ResponderCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["responders"] as ResponderCommandService | undefined;
  if (!service) {
    return {
      content:
        "Responder operations are unavailable: the responder persistence service is not configured.",
      ephemeral: true,
    };
  }
  return service.execute(operation, context);
}

function definition(
  path: CommandDefinition["path"],
  summary: string,
  options: Partial<CommandDefinition> = {},
): CommandDefinition {
  return {
    path,
    summary: text(`commands.${path.join(".")}.summary`, summary),
    description: text(`commands.${path.join(".")}.description`, summary),
    scope: "guild",
    permission: "manage_messages",
    handler: (context) => command(path.join("."), context),
    ...options,
  };
}

const input = {
  name: "input",
  description: text("commands.responders.input.description", "Arguments for this operation."),
  type: "string",
  required: true,
  rest: true,
} as const;

export const respondersManifest: ModuleManifest = {
  id: "responders",
  name: text("modules.responders.name", "Responders"),
  description: text(
    "modules.responders.description",
    "Automatic replies and reactions to message triggers.",
  ),
  defaultEnabled: true,
  intents: ["guild_messages", "message_content"],
  permissions: ["manage_messages", "add_reactions", "read_message_history"],
  retention: {
    category: "server-authored responder configuration and use counters",
    stores: "configuration",
    retention: "Retained until deleted; removed when server data is erased.",
  },
  commands: [
    definition(["autoresponder", "add"], "Add an automatic responder.", { arguments: [input] }),
    definition(["autoresponder", "edit"], "Edit an automatic responder.", { arguments: [input] }),
    definition(["autoresponder", "remove"], "Remove an automatic responder.", {
      arguments: [input],
    }),
    definition(["autoresponder", "list"], "List automatic responders."),
    definition(["autoresponder", "view"], "View an automatic responder.", { arguments: [input] }),
    definition(["autoresponder", "role"], "Restrict a responder to a role.", {
      arguments: [input],
    }),
    definition(["autoresponder", "channel"], "Restrict a responder to a channel.", {
      arguments: [input],
    }),
    definition(["autoresponder", "reset"], "Delete all automatic responders.", {
      permission: "administrator",
    }),
    definition(["autoreact", "add"], "Add a keyword reaction trigger.", { arguments: [input] }),
    definition(["autoreact", "event"], "Add an event reaction trigger.", { arguments: [input] }),
    definition(["autoreact", "channel"], "Add a channel reaction trigger.", { arguments: [input] }),
    definition(["autoreact", "remove"], "Remove a reaction trigger.", { arguments: [input] }),
    definition(["autoreact", "list"], "List reaction triggers."),
    definition(["autoreact", "clear"], "Delete all reaction triggers.", {
      permission: "administrator",
    }),
  ],
  settings: [
    {
      key: "autoresponder.max",
      type: "number",
      schema: z.number().int().min(0).max(500),
      defaultValue: 15,
      label: text("settings.autoresponder.max.label", "Maximum auto responders"),
      help: text(
        "settings.autoresponder.max.help",
        "Entries above the limit are paused, not deleted.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "autoresponder.regex",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.autoresponder.regex.label", "Allow safe regular expressions"),
      help: text("settings.autoresponder.regex.help", "Hostile patterns are always rejected."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "autoreact.max",
      type: "number",
      schema: z.number().int().min(0).max(500),
      defaultValue: 15,
      label: text("settings.autoreact.max.label", "Maximum reaction triggers"),
      help: text("settings.autoreact.max.help", "Maximum reaction triggers in this server."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
