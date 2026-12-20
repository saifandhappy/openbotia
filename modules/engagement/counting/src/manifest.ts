import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface CountingCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["counting"] as CountingCommandService | undefined;
  if (!service) {
    return {
      content:
        "Counting is unavailable: atomic game persistence and the Discord runtime are not configured.",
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
): CommandDefinition {
  return {
    path,
    summary: text(`commands.${path.join(".")}.summary`, summary),
    description: text(`commands.${path.join(".")}.description`, summary),
    scope: "guild",
    ...(permission !== undefined ? { permission } : {}),
    ...(withInput
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.counting.input", "Operation arguments."),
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

export const countingManifest: ModuleManifest = {
  id: "counting",
  name: text("modules.counting.name", "Counting"),
  description: text("modules.counting.description", "An atomic, cooperative counting game."),
  defaultEnabled: false,
  intents: ["guild_messages", "message_content", "guild_message_reactions"],
  permissions: ["manage_messages", "add_reactions", "read_message_history"],
  retention: {
    category: "counting channel state and aggregate member statistics",
    stores: "operational",
    retention: "Retained while counting is enabled; removed with server data.",
  },
  commands: [
    definition(["counting", "setup"], "Set up counting in a channel.", "manage_server", true),
    definition(["counting", "disable"], "Disable counting.", "manage_server"),
    definition(["counting", "config"], "Show counting settings.", "manage_server"),
    definition(["counting", "mode"], "Change strict or relaxed mode.", "manage_server", true),
    definition(["counting", "set"], "Correct the current count.", "manage_server", true),
    definition(["counting", "saves"], "Set daily saves.", "manage_server", true),
    definition(["counting", "role"], "Set fail or milestone roles.", "manage_roles", true),
    definition(["counting", "maths"], "Enable or disable expressions.", "manage_server", true),
    definition(["counting", "stats"], "Show counting statistics.", undefined, true),
    definition(["counting", "leaderboard"], "Show the counting leaderboard."),
    definition(["counting", "record"], "Show the counting record."),
  ],
  settings: [
    {
      key: "counting.mode",
      type: "choice",
      schema: z.enum(["strict", "relaxed"]),
      defaultValue: "strict",
      label: text("settings.counting.mode.label", "Counting mode"),
      help: text("settings.counting.mode.help", "Strict resets on mistakes; relaxed deletes them."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "counting.saves_per_day",
      type: "number",
      schema: z.number().int().min(0).max(100),
      defaultValue: 0,
      label: text("settings.counting.saves.label", "Daily counting saves"),
      help: text("settings.counting.saves.help", "Mistakes absorbed without resetting the count."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "counting.allow_expressions",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.counting.expressions.label", "Allow math expressions"),
      help: text(
        "settings.counting.expressions.help",
        "Enables the bounded safe expression parser.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
