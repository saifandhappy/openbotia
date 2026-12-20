import { z } from "zod";

import { AiNotConfiguredError } from "@openbotia/ai";
import type { CommandContext, ModuleManifest } from "@openbotia/core";
import type { CharacterChatService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

async function list(context: CommandContext) {
  const service = context.services["characters"] as CharacterChatService | undefined;
  if (!service?.configured) {
    return { content: "AI characters are not configured: no AI provider is set.", ephemeral: true };
  }
  return {
    content: "AI character management is available on the server dashboard.",
    ephemeral: true,
  };
}

async function pause(context: CommandContext) {
  const service = context.services["characters"] as CharacterChatService | undefined;
  if (!service?.configured || !context.guildId) {
    return { content: "AI characters are not configured.", ephemeral: true };
  }
  try {
    await service.pause(
      { botId: context.botId, guildId: context.guildId },
      String(context.args["name"]),
    );
    return { content: "The character is paused.", ephemeral: true };
  } catch (error) {
    if (error instanceof AiNotConfiguredError) {
      return { content: "AI characters are not configured.", ephemeral: true };
    }
    throw error;
  }
}

export const aiChatbotManifest: ModuleManifest = {
  id: "ai-chatbot",
  name: text("modules.ai_chatbot.name", "AI characters"),
  description: text(
    "modules.ai_chatbot.description",
    "Optional AI characters in explicitly enabled channels.",
  ),
  defaultEnabled: false,
  retention: {
    category: "character configuration and short AI context",
    stores: "message",
    retention: "Configuration until deleted. Rolling context expires after 24 hours of inactivity.",
  },
  intents: ["message_content"],
  commands: [
    {
      path: ["character", "list"],
      summary: text("commands.character.list.summary", "List AI characters."),
      description: text(
        "commands.character.list.description",
        "Lists configured characters for the server.",
      ),
      scope: "guild",
      handler: list,
    },
    {
      path: ["character", "pause"],
      summary: text("commands.character.pause.summary", "Pause an AI character."),
      description: text(
        "commands.character.pause.description",
        "Stops replies from the character on the next message.",
      ),
      arguments: [
        {
          name: "name",
          description: text("commands.character.name", "Character name or id."),
          type: "string",
          required: true,
          rest: true,
        },
      ],
      permission: "manage_messages",
      scope: "guild",
      handler: pause,
    },
  ],
  settings: [
    {
      key: "ai_chatbot.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.ai_chatbot.enabled", "Enable AI characters"),
      help: text(
        "settings.ai_chatbot.enabled.help",
        "Enabling posts a provider disclosure and honours member opt-outs.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "ai_chatbot.context_messages",
      type: "number",
      schema: z.number().int().min(1).max(20),
      defaultValue: 20,
      label: text("settings.ai_chatbot.context", "Context messages"),
      help: text("settings.ai_chatbot.context.help", "The rolling context cap."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "ai_chatbot.content_setting",
      type: "choice",
      schema: z.enum(["general", "teen_safe"]),
      defaultValue: "general",
      label: text("settings.ai_chatbot.content", "Content setting"),
      help: text("settings.ai_chatbot.content.help", "A fixed safety baseline for characters."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
