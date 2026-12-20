import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface StickyCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["stickyMessages"] as StickyCommandService | undefined;
  return (
    service?.execute(operation, context) ??
    Promise.resolve({
      content:
        "Sticky messages are unavailable: the persistence/runtime service is not configured.",
      ephemeral: true,
    })
  );
}

function definition(
  path: CommandDefinition["path"],
  summary: string,
  withInput = false,
): CommandDefinition {
  return {
    path,
    summary: text(`commands.${path.join(".")}.summary`, summary),
    description: text(`commands.${path.join(".")}.description`, summary),
    scope: "guild",
    permission: "manage_messages",
    ...(withInput
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.sticky.input", "Operation arguments."),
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

export const stickyMessagesManifest: ModuleManifest = {
  id: "sticky-messages",
  name: text("modules.sticky.name", "Sticky messages"),
  description: text(
    "modules.sticky.description",
    "Keep one configured message at the bottom of a channel.",
  ),
  defaultEnabled: true,
  intents: ["guild_messages", "message_content"],
  permissions: ["manage_messages", "read_message_history", "send_messages"],
  retention: {
    category: "sticky channel configuration and current post identity",
    stores: "configuration",
    retention: "Retained until removed; removed with server data.",
  },
  commands: [
    definition(["sticky", "add"], "Set a channel sticky message.", true),
    definition(["sticky", "remove"], "Remove a channel sticky message.", true),
    definition(["sticky", "list"], "List sticky messages."),
    definition(["sticky", "view"], "View a sticky message.", true),
    definition(["sticky", "mode"], "Change sticky reposting mode.", true),
    definition(["sticky", "pause"], "Pause a sticky message.", true),
    definition(["sticky", "resume"], "Resume a sticky message.", true),
  ],
  settings: [
    {
      key: "sticky.max",
      type: "number",
      schema: z.number().int().min(0).max(1_000),
      defaultValue: 25,
      label: text("settings.sticky.max.label", "Maximum sticky messages"),
      help: text("settings.sticky.max.help", "Maximum configured channel stickies."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "sticky.minimum_debounce_ms",
      type: "number",
      schema: z.number().int().min(3_000).max(60_000),
      defaultValue: 5_000,
      label: text("settings.sticky.debounce.label", "Minimum sticky debounce"),
      help: text(
        "settings.sticky.debounce.help",
        "Busy channels are coalesced to protect rate limits.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
