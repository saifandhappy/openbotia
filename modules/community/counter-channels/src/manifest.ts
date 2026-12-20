import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface CounterCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["counterChannels"] as CounterCommandService | undefined;
  if (!service) {
    return {
      content:
        "Counter channels are unavailable: the Discord channel and scheduled-job services are not configured.",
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
    permission: "manage_channels",
    botPermissions: ["manage_channels"],
    ...(withInput
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.counter.input", "Operation arguments."),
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

export const counterChannelsManifest: ModuleManifest = {
  id: "counter-channels",
  name: text("modules.counters.name", "Counter channels"),
  description: text(
    "modules.counters.description",
    "Rate-limited channel names showing live server counts.",
  ),
  defaultEnabled: false,
  intents: ["guilds", "guild_members", "guild_presences", "guild_voice_states"],
  permissions: ["manage_channels", "view_channel"],
  retention: {
    category: "counter definitions and last rename state",
    stores: "configuration",
    retention: "Retained until removed; removed with server data.",
  },
  commands: [
    definition(["counter", "add"], "Add a counter channel.", true),
    definition(["counter", "remove"], "Remove a counter channel.", true),
    definition(["counter", "list"], "List counter channels."),
    definition(["counter", "name"], "Change a counter name template.", true),
    definition(["counter", "refresh"], "Refresh a counter if rate limits allow.", true),
  ],
  settings: [
    {
      key: "counters.max",
      type: "number",
      schema: z.number().int().min(0).max(1_000),
      defaultValue: 25,
      label: text("settings.counters.max.label", "Maximum counter channels"),
      help: text("settings.counters.max.help", "Maximum configured live counters."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "counters.min_interval_ms",
      type: "number",
      schema: z.number().int().min(300_000).max(86_400_000),
      defaultValue: 600_000,
      label: text("settings.counters.interval.label", "Minimum counter interval"),
      help: text(
        "settings.counters.interval.help",
        "Updates are coalesced around Discord rename limits.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
