import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface GiveawayCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["giveaways"] as GiveawayCommandService | undefined;
  if (!service) {
    return {
      content:
        "Giveaways are unavailable: durable jobs and the Discord interaction service are not configured.",
      ephemeral: true,
    };
  }
  return service.execute(operation, context);
}

function definition(
  path: CommandDefinition["path"],
  summary: string,
  permission = "manage_server",
  input = true,
): CommandDefinition {
  return {
    path,
    summary: text(`commands.${path.join(".")}.summary`, summary),
    description: text(`commands.${path.join(".")}.description`, summary),
    scope: "guild",
    permission,
    ...(input
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.giveaway.input", "Operation arguments."),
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

export const giveawaysManifest: ModuleManifest = {
  id: "giveaways",
  name: text("modules.giveaways.name", "Giveaways"),
  description: text("modules.giveaways.description", "Timed, auditable weighted prize draws."),
  defaultEnabled: true,
  intents: ["guild_messages", "guild_message_reactions"],
  permissions: ["send_messages", "embed_links", "add_reactions", "read_message_history"],
  retention: {
    category: "giveaway state, entries, winners, and draw evidence",
    stores: "operational",
    retention:
      "Running state until completion; ended rows and entries retained 30 days by default.",
  },
  commands: [
    definition(["giveaway", "start"], "Start a timed giveaway."),
    definition(["giveaway", "create"], "Open the guided giveaway form.", "manage_server", false),
    definition(["giveaway", "end"], "End a giveaway now."),
    definition(["giveaway", "reroll"], "Reroll replacement winners."),
    definition(["giveaway", "edit"], "Edit a running giveaway."),
    definition(["giveaway", "cancel"], "Cancel a running giveaway."),
    definition(["giveaway", "list"], "List giveaways.", "manage_server", false),
    definition(["giveaway", "entries"], "List giveaway entries."),
    definition(["giveaway", "preset"], "Manage giveaway presets."),
    definition(["giveaway", "template"], "Set or clear giveaway templates."),
    definition(["giveaway", "manager"], "Set the giveaway manager role."),
    definition(["giveaway", "dm"], "Enable or disable winner DMs."),
    definition(["giveaway", "blacklist"], "Blacklist an entrant."),
    definition(["giveaway", "unblacklist"], "Unblacklist an entrant."),
  ],
  settings: [
    {
      key: "giveaways.active.max",
      type: "number",
      schema: z.number().int().min(0).max(1_000),
      defaultValue: 10,
      label: text("settings.giveaway.active.label", "Maximum active giveaways"),
      help: text("settings.giveaway.active.help", "Maximum running giveaways per server."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "giveaways.dm_winners",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.giveaway.dm.label", "DM winners"),
      help: text("settings.giveaway.dm.help", "Winner DMs fall back to channel-only claims."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "giveaways.requirements",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.giveaway.requirements.label", "Allow eligibility requirements"),
      help: text(
        "settings.giveaway.requirements.help",
        "Allows role, level, age, and stay requirements.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
