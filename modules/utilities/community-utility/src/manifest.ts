import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface CommunityUtilityCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["communityUtility"] as
    CommunityUtilityCommandService | undefined;
  if (!service) {
    return {
      content: "This utility operation is unavailable because its adapter is not configured.",
      ephemeral: true,
    };
  }
  return service.execute(operation, context);
}

function definition(
  path: CommandDefinition["path"],
  summary: string,
  permission?: string,
  input = false,
  aliases?: readonly string[],
): CommandDefinition {
  return {
    path,
    ...(aliases ? { aliases } : {}),
    summary: text(`commands.${path.join(".")}.summary`, summary),
    description: text(`commands.${path.join(".")}.description`, summary),
    scope: "guild",
    ...(permission !== undefined ? { permission } : {}),
    ...(input
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.community_utility.input", "Operation arguments."),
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

export const communityUtilityManifest: ModuleManifest = {
  id: "community-utility",
  name: text("modules.community_utility.name", "Community utility"),
  description: text(
    "modules.community_utility.description",
    "Translation, birthdays, highlights, colours, timestamps, polls, and first-message tools.",
  ),
  defaultEnabled: true,
  intents: ["guild_messages", "message_content"],
  retention: {
    category: "global birthday preferences and per-server highlight subscriptions",
    stores: "configuration",
    retention: "Retained until reset or erased; birth years are never displayed.",
  },
  commands: [
    definition(
      ["translate", "text"],
      "Translate text through a configured provider.",
      undefined,
      true,
      ["translate"],
    ),
    definition(
      ["translate", "auto"],
      "Enable assisted channel translation.",
      "manage_server",
      true,
    ),
    definition(["define"], "Look up a word through a configured dictionary.", undefined, true),
    definition(["utility", "birthday", "set"], "Set a personal birthday.", undefined, true, [
      "birthday set",
    ]),
    definition(["utility", "birthday", "show"], "Show a visible birthday.", undefined, true, [
      "birthday show",
    ]),
    definition(["utility", "birthday", "reset"], "Delete your birthday.", undefined, false, [
      "birthday reset",
    ]),
    definition(
      ["utility", "birthday", "list"],
      "List upcoming visible birthdays.",
      undefined,
      false,
      ["birthday list"],
    ),
    definition(
      ["utility", "birthday", "channel"],
      "Set the announcement channel.",
      "manage_server",
      true,
      ["birthday channel"],
    ),
    definition(
      ["utility", "birthday", "role"],
      "Set the temporary birthday role.",
      "manage_roles",
      true,
      ["birthday role"],
    ),
    definition(
      ["utility", "birthday", "message"],
      "Set birthday announcement text.",
      "manage_server",
      true,
      ["birthday message"],
    ),
    definition(["poll"], "Create a native Discord poll.", undefined, true),
    definition(["colour"], "Show a colour swatch.", undefined, true),
    definition(["timestamp"], "Create a Discord timestamp.", undefined, true),
    definition(["firstmessage"], "Link to a channel's first message.", undefined, true),
    definition(["highlight", "add"], "Watch for a keyword.", undefined, true),
    definition(["highlight", "remove"], "Stop watching a keyword.", undefined, true),
    definition(["highlight", "list"], "List personal highlights."),
  ],
  settings: [
    {
      key: "translate.per_day",
      type: "number",
      schema: z.number().int().min(0).max(10_000),
      defaultValue: 25,
      label: text("settings.translate.limit.label", "Translations per member per day"),
      help: text(
        "settings.translate.limit.help",
        "External translation stays unavailable until configured.",
      ),
      scope: "user",
    },
    {
      key: "highlights.max",
      type: "number",
      schema: z.number().int().min(0).max(1_000),
      defaultValue: 20,
      label: text("settings.highlights.max.label", "Highlight words per member"),
      help: text("settings.highlights.max.help", "Maximum words watched in each server."),
      scope: "member",
    },
    {
      key: "birthday.server_timezone",
      type: "string",
      schema: z.string().min(1).max(64),
      defaultValue: "UTC",
      label: text("settings.birthday.timezone.label", "Birthday timezone"),
      help: text(
        "settings.birthday.timezone.help",
        "Timezone used for daily birthday announcements.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
