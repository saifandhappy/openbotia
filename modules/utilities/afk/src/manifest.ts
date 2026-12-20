import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface AfkCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

export const AFK_SERVICE = "afk";

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["afk"] as AfkCommandService | undefined;
  if (!service) {
    return {
      content:
        "AFK is unavailable: its persistence and automod safety services are not configured.",
      ephemeral: true,
    };
  }
  return service.execute(operation, context);
}

function definition(
  path: CommandDefinition["path"],
  summary: string,
  permission?: string,
  optionalInput = false,
  aliases?: readonly string[],
): CommandDefinition {
  return {
    path,
    ...(aliases ? { aliases } : {}),
    summary: text(`commands.${path.join(".")}.summary`, summary),
    description: text(`commands.${path.join(".")}.description`, summary),
    scope: "guild",
    ...(permission !== undefined ? { permission } : {}),
    ...(optionalInput
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.afk.input", "Operation arguments."),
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

export const afkManifest: ModuleManifest = {
  id: "afk",
  name: text("modules.afk.name", "AFK"),
  description: text(
    "modules.afk.description",
    "Away reasons, mention summaries, and return announcements.",
  ),
  defaultEnabled: true,
  intents: ["guild_messages", "message_content"],
  permissions: ["send_messages", "read_message_history", "manage_nicknames"],
  retention: {
    category: "active AFK status and private mention summaries",
    stores: "operational",
    retention:
      "Active state persists until return; mention summaries are removed after return or 30 days.",
  },
  commands: [
    definition(["afk", "set"], "Go AFK or set an AFK return time.", undefined, true, ["afk"]),
    definition(["afk", "off"], "End AFK without posting a welcome message."),
    definition(["afk", "scope"], "Set AFK scope.", undefined, true),
    definition(["afk", "mentions"], "Show private AFK mentions."),
    definition(["afk", "dm"], "Enable or disable AFK mention DMs.", undefined, true),
    definition(["afk", "list"], "List members currently AFK.", "manage_messages"),
    definition(["afk", "clear"], "Clear another member's AFK.", "manage_messages", true),
    definition(["afk", "config"], "Show server AFK settings.", "manage_server"),
  ],
  settings: [
    {
      key: "afk.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.afk.enabled.label", "Allow AFK"),
      help: text("settings.afk.enabled.help", "Allows members to mark themselves AFK."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "afk.reason.max_length",
      type: "number",
      schema: z.number().int().min(1).max(2_000),
      defaultValue: 500,
      label: text("settings.afk.reason.label", "Maximum AFK reason length"),
      help: text("settings.afk.reason.help", "Reasons are filtered and cannot mass-mention."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "afk.nickname_prefix",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.afk.nickname.label", "Add AFK nickname prefix"),
      help: text("settings.afk.nickname.help", "Failures caused by role hierarchy are ignored."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "messageCreate",
      order: 300,
      handler: async (event, context) => {
        const message = event as {
          authorId?: string;
          mentionedMemberIds?: readonly string[];
          channelId?: string;
          messageId?: string;
          jumpUrl?: string;
          content?: string;
          authorIsBot?: boolean;
          isMassMention?: boolean;
          isAfkCommand?: boolean;
        };
        if (!context.guildId || !message.authorId || !message.channelId || !message.messageId) {
          return;
        }
        const implementation = context.services[AFK_SERVICE] as
          | {
              handleMessage(
                target: { botId: string; guildId: string },
                input: {
                  memberId: string;
                  mentionedMemberIds: readonly string[];
                  channelId: string;
                  messageId: string;
                  jumpUrl: string;
                  content: string;
                  isBot: boolean;
                  isMassMention: boolean;
                  isAfkCommand: boolean;
                },
              ): Promise<void>;
            }
          | undefined;
        if (!implementation) {
          return;
        }
        await implementation.handleMessage(
          { botId: context.botId, guildId: context.guildId },
          {
            memberId: message.authorId,
            mentionedMemberIds: message.mentionedMemberIds ?? [],
            channelId: message.channelId,
            messageId: message.messageId,
            jumpUrl: message.jumpUrl ?? "",
            content: message.content ?? "",
            isBot: message.authorIsBot === true,
            isMassMention: message.isMassMention === true,
            isAfkCommand: message.isAfkCommand === true,
          },
        );
      },
    },
  ],
};
