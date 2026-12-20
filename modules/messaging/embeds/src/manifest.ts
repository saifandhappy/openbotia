import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import type { EmbedRenderContext, EmbedService, MentionPolicy } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext): EmbedService {
  const value = context.services["embeds"];
  if (!value) {
    throw new Error("Embeds are unavailable because no Discord message adapter is configured.");
  }
  return value as EmbedService;
}

function guild(context: CommandContext): string {
  if (!context.guildId) throw new Error("Embeds require a server.");
  return context.guildId;
}

function renderContext(context: CommandContext): EmbedRenderContext {
  return {
    actorId: context.actorId,
    guildId: guild(context),
    ...(context.services["actorName"] !== undefined
      ? { actorName: String(context.services["actorName"]) }
      : {}),
    ...(context.services["guildName"] !== undefined
      ? { guildName: String(context.services["guildName"]) }
      : {}),
  };
}

function mentionPolicy(context: CommandContext): MentionPolicy {
  return {
    allowEveryone: context.services["allowEveryoneMentions"] === true,
    allowRoles: context.services["allowRoleMentions"] === true,
    ...(Array.isArray(context.services["permittedMentionRoleIds"])
      ? { permittedRoleIds: context.services["permittedMentionRoleIds"] as string[] }
      : {}),
  };
}

async function send(context: CommandContext) {
  const channelId = String(context.args["channel"] ?? "");
  const script = String(context.args["script"] ?? "");
  const messageId = await service(context).send(
    channelId,
    script,
    renderContext(context),
    mentionPolicy(context),
  );
  return { content: `Sent message \`${messageId}\` to <#${channelId}>.` };
}

async function edit(context: CommandContext) {
  await service(context).edit(
    context.botId,
    guild(context),
    String(context.args["channel"] ?? ""),
    String(context.args["message"] ?? ""),
    String(context.args["script"] ?? ""),
    renderContext(context),
    mentionPolicy(context),
  );
  return { content: "The bot message was edited and its previous script was archived." };
}

async function save(context: CommandContext) {
  await service(context).save(
    context.botId,
    guild(context),
    String(context.args["name"] ?? ""),
    String(context.args["script"] ?? ""),
    context.actorId,
    mentionPolicy(context),
  );
  return { content: "Saved embed script updated.", ephemeral: true };
}

export const embedsManifest: ModuleManifest = {
  id: "embeds",
  name: text("modules.embeds.name", "Embeds"),
  description: text(
    "modules.embeds.description",
    "Validate, send, edit, save, post and synchronise scripted messages.",
  ),
  defaultEnabled: true,
  retention: {
    category: "saved embed scripts and posted copy index",
    stores: "configuration",
    retention: "Retained until deleted; edit history is bounded by operator policy.",
  },
  commands: [
    {
      path: ["embed", "send"],
      summary: text("commands.embed.send", "Send a scripted message."),
      description: text(
        "commands.embed.send.description",
        "Validates and posts a message as the bot.",
      ),
      scope: "guild",
      permission: "manage_messages",
      arguments: [
        {
          name: "channel",
          type: "channel",
          required: true,
          description: text("args.channel", "Destination channel."),
        },
        {
          name: "script",
          type: "string",
          required: true,
          rest: true,
          description: text("args.script", "OpenBotia script."),
        },
      ],
      handler: send,
    },
    {
      path: ["embed", "edit"],
      summary: text("commands.embed.edit", "Edit a bot message."),
      description: text(
        "commands.embed.edit.description",
        "Refuses non-bot messages and records the prior script.",
      ),
      scope: "guild",
      permission: "manage_messages",
      arguments: [
        {
          name: "channel",
          type: "channel",
          required: true,
          description: text("args.channel", "Message channel."),
        },
        {
          name: "message",
          type: "string",
          required: true,
          description: text("args.message", "Message id."),
        },
        {
          name: "script",
          type: "string",
          required: true,
          rest: true,
          description: text("args.script", "Replacement script."),
        },
      ],
      handler: edit,
    },
    {
      path: ["embed", "preview"],
      summary: text("commands.embed.preview", "Preview a script."),
      description: text("commands.embed.preview.description", "Returns rendered text privately."),
      scope: "guild",
      arguments: [
        {
          name: "script",
          type: "string",
          required: true,
          rest: true,
          description: text("args.script", "OpenBotia script."),
        },
      ],
      handler: async (context) => {
        const result = service(context).validate(
          String(context.args["script"] ?? ""),
          mentionPolicy(context),
        );
        if (!result.valid) {
          return {
            content: result.issues.map((issue) => `${issue.part}: ${issue.message}`).join("\n"),
            ephemeral: true,
          };
        }
        return {
          content: result.message?.content ?? "Script is valid and contains embed components.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["embed", "save"],
      summary: text("commands.embed.save", "Save a script."),
      description: text(
        "commands.embed.save.description",
        "Stores or versions a named embed script.",
      ),
      scope: "guild",
      permission: "manage_messages",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("args.name", "Saved name."),
        },
        {
          name: "script",
          type: "string",
          required: true,
          rest: true,
          description: text("args.script", "OpenBotia script."),
        },
      ],
      handler: save,
    },
    {
      path: ["embed", "post"],
      summary: text("commands.embed.post", "Post a saved embed."),
      description: text(
        "commands.embed.post.description",
        "Posts a saved version and tracks the copy.",
      ),
      scope: "guild",
      permission: "manage_messages",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("args.name", "Saved name."),
        },
        {
          name: "channel",
          type: "channel",
          required: true,
          description: text("args.channel", "Destination channel."),
        },
      ],
      handler: async (context) => {
        const id = await service(context).post(
          context.botId,
          guild(context),
          String(context.args["name"] ?? ""),
          String(context.args["channel"] ?? ""),
          renderContext(context),
          mentionPolicy(context),
        );
        return { content: `Posted tracked copy \`${id}\`.` };
      },
    },
    {
      path: ["embed", "list"],
      summary: text("commands.embed.list", "List saved embeds."),
      description: text("commands.embed.list.description", "Shows saved names and versions."),
      scope: "guild",
      permission: "manage_messages",
      handler: async (context) => {
        const saved = await service(context).list(context.botId, guild(context));
        return {
          content:
            saved.length === 0
              ? "No saved embeds."
              : saved.map((entry) => `${entry.name} (v${entry.version})`).join("\n"),
          ephemeral: true,
        };
      },
    },
    {
      path: ["embed", "view"],
      summary: text("commands.embed.view", "View a saved script."),
      description: text("commands.embed.view.description", "Returns the raw stored script."),
      scope: "guild",
      permission: "manage_messages",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("args.name", "Saved name."),
        },
      ],
      handler: async (context) => {
        const saved = await service(context).view(
          context.botId,
          guild(context),
          String(context.args["name"] ?? ""),
        );
        return { content: saved.script, ephemeral: true };
      },
    },
    {
      path: ["embed", "sync"],
      summary: text("commands.embed.sync", "Synchronise posted copies."),
      description: text(
        "commands.embed.sync.description",
        "Updates tracked bot messages to the saved version.",
      ),
      scope: "guild",
      permission: "manage_messages",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("args.name", "Saved name."),
        },
      ],
      handler: async (context) => {
        const updated = await service(context).sync(
          context.botId,
          guild(context),
          String(context.args["name"] ?? ""),
          renderContext(context),
          mentionPolicy(context),
        );
        return { content: `Updated ${updated} tracked copies.` };
      },
    },
  ],
  settings: [
    {
      key: "embeds.saved.max",
      type: "number",
      schema: z.number().int().min(1).max(1_000),
      defaultValue: 100,
      label: text("settings.embeds.max", "Saved embed limit"),
      help: text("settings.embeds.maxHelp", "Maximum saved embeds per server."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
