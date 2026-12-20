import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface SnipeCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["snipe"] as SnipeCommandService | undefined;
  if (!service) {
    return {
      content: "Snipe is unavailable: the short-lived cache service is not configured.",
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
              description: text("commands.snipe.input", "Operation arguments."),
              type: "string",
              required: false,
              rest: true,
            } as const,
          ],
        }
      : {}),
    handler: (context) => command(path.join("."), context),
  };
}

export const snipeManifest: ModuleManifest = {
  id: "snipe",
  name: text("modules.snipe.name", "Snipe"),
  description: text(
    "modules.snipe.description",
    "Short-lived, opt-out access to recently removed messages.",
  ),
  defaultEnabled: false,
  intents: ["guild_messages", "message_content", "guild_message_reactions"],
  permissions: ["read_message_history", "view_channel"],
  retention: {
    category: "short-lived deleted/edited/reaction cache plus durable privacy choices",
    stores: "message",
    retention:
      "Entries live only in cache for at most the configured lifetime; opt-outs persist until removed.",
  },
  commands: [
    definition(["snipe", "show"], "Show a recently deleted message.", undefined, true, ["snipe"]),
    definition(["editsnipe"], "Show a message before its edit.", undefined, true),
    definition(["reactionsnipe"], "Show a recently removed reaction.", undefined, true),
    definition(["clearsnipe"], "Clear this channel's snipe cache.", "manage_messages"),
    definition(["snipe", "settings"], "Configure snipe access.", "manage_server"),
    definition(["snipe", "optout"], "Exclude your messages from snipe."),
    definition(["snipe", "optin"], "Allow your messages to be sniped again."),
  ],
  settings: [
    {
      key: "snipe.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.snipe.enabled.label", "Enable snipe"),
      help: text(
        "settings.snipe.enabled.help",
        "Off by default because deleted content is sensitive.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "snipe.lifetime_ms",
      type: "number",
      schema: z.number().int().min(1_000).max(86_400_000),
      defaultValue: 7_200_000,
      label: text("settings.snipe.lifetime.label", "Snipe lifetime"),
      help: text("settings.snipe.lifetime.help", "Maximum cache lifetime for a message."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "snipe.entries.max",
      type: "number",
      schema: z.number().int().min(1).max(50),
      defaultValue: 10,
      label: text("settings.snipe.entries.label", "Entries per channel"),
      help: text("settings.snipe.entries.help", "Maximum recent entries held in memory."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
