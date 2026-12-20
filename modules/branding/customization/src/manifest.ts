import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { CustomizationService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const CUSTOMIZATION_SERVICE = "customization.service";

function service(context: CommandContext | EventContext): CustomizationService {
  const value = context.services[CUSTOMIZATION_SERVICE];
  if (!(value instanceof CustomizationService)) {
    throw new Error("The customization service is not available.");
  }
  return value;
}

function target(context: CommandContext) {
  if (!context.guildId) {
    throw new Error("This command is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const customizationManifest: ModuleManifest = {
  id: "customization",
  name: text("modules.customization.name", "Persona and customization"),
  description: text(
    "modules.customization.description",
    "Per-server bot profile, reply theme and persona.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["customize", "nickname"],
      summary: text("commands.customize.nickname.summary", "Set the bot nickname."),
      description: text(
        "commands.customize.nickname.description",
        "Changes the bot nickname in this server.",
      ),
      arguments: [
        {
          name: "name",
          description: text("commands.customize.name", "The new nickname."),
          type: "string",
          required: true,
          maxLength: 32,
          rest: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const state = await service(context).setNickname(
          target(context),
          context.actorId,
          String(context.args["name"] ?? ""),
        );
        return {
          content: `Bot nickname set to **${state.nickname ?? "default"}**.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["customize", "bio"],
      summary: text("commands.customize.bio.summary", "Set the bot bio."),
      description: text(
        "commands.customize.bio.description",
        "Changes the bot bio in this server.",
      ),
      arguments: [
        {
          name: "text",
          description: text("commands.customize.bio.text", "About-me text."),
          type: "string",
          required: true,
          maxLength: 190,
          rest: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const state = await service(context).setBio(
          target(context),
          context.actorId,
          String(context.args["text"] ?? ""),
        );
        return { content: `Bot bio updated (${state.bio.length}/190).`, ephemeral: true };
      },
    },
    {
      path: ["customize", "view"],
      summary: text("commands.customize.view.summary", "View the bot profile."),
      description: text("commands.customize.view.description", "Shows profile and theme values."),
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const state = await service(context).view(target(context));
        return {
          content: [
            `Persona: **${state.persona}**`,
            `Nickname: ${state.nickname ?? "instance default"}`,
            `Tone: ${state.tone}`,
            `Replies: ${state.theme.embeds ? "embeds" : "plain text"}`,
          ].join("\n"),
          ephemeral: true,
        };
      },
    },
    {
      path: ["customize", "reset"],
      summary: text("commands.customize.reset.summary", "Reset customization."),
      description: text(
        "commands.customize.reset.description",
        "Restores profile, theme and persona defaults.",
      ),
      permission: "administrator",
      scope: "guild",
      handler: async (context) => {
        await service(context).reset(target(context), context.actorId);
        return { content: "Bot customization was reset.", ephemeral: true };
      },
    },
    {
      path: ["persona", "set"],
      summary: text("commands.persona.set.summary", "Apply a persona."),
      description: text(
        "commands.persona.set.description",
        "Applies a persona in one audited batch.",
      ),
      arguments: [
        {
          name: "name",
          description: text("commands.persona.name", "Persona name."),
          type: "string",
          required: true,
          choices: ["neutral", "friendly", "minimal"],
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const state = await service(context).applyPersona(
          target(context),
          context.actorId,
          String(context.args["name"] ?? ""),
        );
        return { content: `Persona **${state.persona}** is active.`, ephemeral: true };
      },
    },
    {
      path: ["theme", "set"],
      summary: text("commands.theme.set.summary", "Set the reply style."),
      description: text("commands.theme.set.description", "Chooses themed or plain-text replies."),
      arguments: [
        {
          name: "style",
          description: text("commands.theme.style", "Reply style."),
          type: "string",
          required: true,
          choices: ["embed", "plain"],
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        await service(context).setTheme(target(context), context.actorId, {
          embeds: context.args["style"] === "embed",
        });
        return {
          content: `Reply style set to **${String(context.args["style"])}**.`,
          ephemeral: true,
        };
      },
    },
  ],
  settings: [
    {
      key: "customization.show_author",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.customization.author.label", "Show command author"),
      help: text(
        "settings.customization.author.help",
        "Includes the initiating member on replies.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "customization.default_theme",
      type: "choice",
      schema: z.enum(["neutral", "friendly", "minimal"]),
      defaultValue: "neutral",
      label: text("settings.customization.theme.label", "Default reply theme"),
      help: text("settings.customization.theme.help", "Reply style used before a custom theme."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "customization.profile_asset_review",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.customization.review.label", "Review profile images"),
      help: text(
        "settings.customization.review.help",
        "Requires operator review for uploaded profile assets.",
      ),
      scope: "guild",
      permission: "administrator",
    },
  ],
  events: [
    {
      name: "entitlement.changed",
      order: 800,
      handler: async (_event, context) => {
        if (context.guildId) {
          await service(context).reconcileEntitlement({
            botId: context.botId,
            guildId: context.guildId,
          });
        }
      },
    },
  ],
  intents: ["Guilds"],
  permissions: ["ManageGuild"],
  retention: {
    category: "user-facing configuration",
    stores: "configuration",
    retention: "Retained with the server; profile assets follow object-storage retention.",
  },
};
