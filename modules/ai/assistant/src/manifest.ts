import { z } from "zod";

import { AiNotConfiguredError } from "@openbotia/ai";
import type { CommandContext, ModuleManifest } from "@openbotia/core";
import type { AssistantService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });
const unavailable = "AI is not configured for this instance. The operator must set a provider.";

async function ask(context: CommandContext) {
  const service = context.services["assistant"] as AssistantService | undefined;
  if (!service?.configured || !context.guildId) {
    return { content: unavailable, ephemeral: true };
  }
  try {
    const result = await service.ask(
      { botId: context.botId, guildId: context.guildId, userId: context.actorId },
      context.actorId,
      String(context.args["question"]),
    );
    return { content: result.answer, ephemeral: true };
  } catch (error) {
    if (error instanceof AiNotConfiguredError) {
      return { content: unavailable, ephemeral: true };
    }
    throw error;
  }
}

async function linkAssistant(context: CommandContext) {
  const service = context.services["assistant"] as AssistantService | undefined;
  if (!service?.configured) {
    return { content: unavailable, ephemeral: true };
  }
  return {
    content:
      "Open the dashboard assistant for this server. Proposed settings are never applied without your confirmation.",
    ephemeral: true,
  };
}

async function usage(context: CommandContext) {
  const service = context.services["assistant"] as AssistantService | undefined;
  if (!service?.configured) {
    return { content: unavailable, ephemeral: true };
  }
  return {
    content:
      "Assistant and ask usage is available in the AI usage dashboard and resets at 00:00 UTC.",
    ephemeral: true,
  };
}

export const assistantManifest: ModuleManifest = {
  id: "assistant",
  name: text("modules.assistant.name", "Assistant"),
  description: text(
    "modules.assistant.description",
    "AI-assisted setup proposals and bot questions.",
  ),
  defaultEnabled: false,
  retention: {
    category: "short-lived AI proposals and quota counts",
    stores: "operational",
    retention: "Proposals expire after 15 minutes; usage is retained per the AI quota policy.",
  },
  commands: [
    {
      path: ["assistant", "open"],
      aliases: ["assistant"],
      summary: text("commands.assistant.summary", "Open the setup assistant."),
      description: text(
        "commands.assistant.description",
        "Links to the dashboard assistant. Changes require confirmation.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: linkAssistant,
    },
    {
      path: ["assistant", "usage"],
      summary: text("commands.assistant.usage.summary", "Show AI usage."),
      description: text(
        "commands.assistant.usage.description",
        "Shows request usage and the UTC reset time.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: usage,
    },
    {
      path: ["ask"],
      summary: text("commands.ask.summary", "Ask a bot question."),
      description: text(
        "commands.ask.description",
        "Answers from OpenBotia documentation without changing anything.",
      ),
      arguments: [
        {
          name: "question",
          description: text("commands.ask.question", "The question to answer."),
          type: "string",
          required: true,
          rest: true,
          maxLength: 2_000,
        },
      ],
      scope: "guild",
      cooldownMs: 3_000,
      handler: ask,
    },
  ],
  settings: [
    {
      key: "assistant.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.assistant.enabled", "Enable setup assistant"),
      help: text("settings.assistant.enabled.help", "Requires an operator-configured AI provider."),
      scope: "guild",
      permission: "administrator",
    },
    {
      key: "assistant.ask_members",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.assistant.ask_members", "Allow members to use ask"),
      help: text("settings.assistant.ask_members.help", "Off means staff only."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "assistant.batch_max",
      type: "number",
      schema: z.number().int().min(1).max(100),
      defaultValue: 20,
      label: text("settings.assistant.batch_max", "Maximum changes per batch"),
      help: text("settings.assistant.batch_max.help", "Large jobs become separate checklists."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
