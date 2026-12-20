import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface AutoThreadCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["autoThread"] as AutoThreadCommandService | undefined;
  if (!service) {
    return {
      content: "Auto-thread is unavailable: the Discord thread runtime is not configured.",
      ephemeral: true,
    };
  }
  return service.execute(operation, context);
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
    permission: "manage_threads",
    ...(withInput
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.autothread.input", "Operation arguments."),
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

export const autoThreadManifest: ModuleManifest = {
  id: "auto-thread",
  name: text("modules.autothread.name", "Auto thread"),
  description: text(
    "modules.autothread.description",
    "Create a discussion thread for new channel messages.",
  ),
  defaultEnabled: true,
  intents: ["guild_messages", "message_content"],
  permissions: ["create_public_threads", "send_messages_in_threads", "manage_threads"],
  retention: {
    category: "per-channel auto-thread policy",
    stores: "configuration",
    retention: "Retained until disabled; removed with server data.",
  },
  commands: [
    definition(["autothread", "add"], "Enable auto-thread for a channel.", true),
    definition(["autothread", "remove"], "Disable auto-thread for a channel.", true),
    definition(["autothread", "list"], "List auto-thread channels."),
    definition(["autothread", "name"], "Set the thread name template.", true),
    definition(["autothread", "archive"], "Set the auto-archive duration.", true),
    definition(["autothread", "message"], "Set the optional first message.", true),
    definition(["autothread", "filter"], "Set the accepted message type.", true),
    definition(["autothread", "strict"], "Delete messages rejected by the filter.", true),
    definition(["autothread", "slowmode"], "Set thread slowmode.", true),
    definition(["autothread", "ignore"], "Ignore a role.", true),
  ],
  settings: [
    {
      key: "autothread.channels.max",
      type: "number",
      schema: z.number().int().min(0).max(1_000),
      defaultValue: 25,
      label: text("settings.autothread.max.label", "Maximum auto-thread channels"),
      help: text("settings.autothread.max.help", "Maximum enabled channels in a server."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "autothread.queue_spacing_ms",
      type: "number",
      schema: z.number().int().min(250).max(10_000),
      defaultValue: 750,
      label: text("settings.autothread.spacing.label", "Thread creation spacing"),
      help: text("settings.autothread.spacing.help", "Spaces bursts to respect Discord limits."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
