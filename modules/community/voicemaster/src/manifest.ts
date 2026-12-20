import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { VoiceMasterService } from "./service.js";
import type { VoiceControlAction } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const VOICEMASTER_SERVICE = "voicemaster.service";

function service(context: CommandContext | EventContext): VoiceMasterService {
  const value = context.services[VOICEMASTER_SERVICE];
  if (!(value instanceof VoiceMasterService)) {
    throw new Error("The VoiceMaster service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

async function simpleControl(context: CommandContext, action: VoiceControlAction) {
  const channelId =
    typeof context.args["channel"] === "string" ? context.args["channel"] : context.channelId;
  if (!channelId) {
    throw new Error("Run this in a temporary voice channel or pass its channel id.");
  }
  await service(context).control(target(context), context.actorId, channelId, action);
}

export const voiceMasterManifest: ModuleManifest = {
  id: "voicemaster",
  name: text("modules.voicemaster.name", "VoiceMaster"),
  description: text(
    "modules.voicemaster.description",
    "Temporary owner-controlled voice channels created from join hubs.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["voicemaster", "add"],
      summary: text("commands.voicemaster.add.summary", "Add a join-to-create hub."),
      description: text(
        "commands.voicemaster.add.description",
        "Registers a voice channel as a hub.",
      ),
      arguments: [
        {
          name: "name",
          description: text("commands.voicemaster.name", "Hub name."),
          type: "string",
          required: true,
          maxLength: 100,
        },
        {
          name: "voice_channel",
          description: text("commands.voicemaster.voice_channel", "Hub voice channel id."),
          type: "channel",
          required: true,
        },
        {
          name: "category",
          description: text("commands.voicemaster.category", "Destination category id."),
          type: "channel",
        },
      ],
      permission: "manage_server",
      botPermissions: ["manage_channels", "move_members"],
      scope: "guild",
      handler: async (context) => {
        const hub = await service(context).addHub(
          target(context),
          String(context.args["name"] ?? ""),
          String(context.args["voice_channel"] ?? ""),
          typeof context.args["category"] === "string" ? context.args["category"] : null,
        );
        return { content: `VoiceMaster hub \`${hub.id}\` added.`, ephemeral: true };
      },
    },
    {
      path: ["voicemaster", "remove"],
      summary: text("commands.voicemaster.remove.summary", "Remove a hub."),
      description: text(
        "commands.voicemaster.remove.description",
        "Deletes the hub and its live channels.",
      ),
      arguments: [
        {
          name: "hub_id",
          description: text("commands.voicemaster.hub_id", "Hub id."),
          type: "string",
          required: true,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const removed = await service(context).removeHub(
          target(context),
          String(context.args["hub_id"] ?? ""),
        );
        return { content: removed ? "Hub removed." : "Hub not found.", ephemeral: true };
      },
    },
    {
      path: ["voicemaster", "list"],
      summary: text("commands.voicemaster.list.summary", "List VoiceMaster hubs."),
      description: text(
        "commands.voicemaster.list.description",
        "Shows configured join-to-create hubs.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const hubs = await service(context).listHubs(target(context));
        return {
          content:
            hubs
              .map((hub) => `- ${hub.name}: \`${hub.id}\`, hub <#${hub.voiceChannelId}>`)
              .join("\n") || "No VoiceMaster hubs are configured.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["vc", "lock"],
      summary: text("commands.vc.lock.summary", "Lock your temporary channel."),
      description: text("commands.vc.lock.description", "Prevents others from joining."),
      scope: "guild",
      handler: async (context) => {
        await simpleControl(context, { type: "lock" });
        return { content: "Channel locked.", ephemeral: true };
      },
    },
    {
      path: ["vc", "unlock"],
      summary: text("commands.vc.unlock.summary", "Unlock your temporary channel."),
      description: text("commands.vc.unlock.description", "Allows others to join."),
      scope: "guild",
      handler: async (context) => {
        await simpleControl(context, { type: "unlock" });
        return { content: "Channel unlocked.", ephemeral: true };
      },
    },
    {
      path: ["vc", "rename"],
      summary: text("commands.vc.rename.summary", "Rename your temporary channel."),
      description: text("commands.vc.rename.description", "Changes the current channel name."),
      arguments: [
        {
          name: "name",
          description: text("commands.vc.name", "New channel name."),
          type: "string",
          required: true,
          rest: true,
          maxLength: 100,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await simpleControl(context, {
          type: "rename",
          value: String(context.args["name"] ?? ""),
        });
        return { content: "Channel renamed.", ephemeral: true };
      },
    },
    {
      path: ["vc", "limit"],
      summary: text("commands.vc.limit.summary", "Set a member limit."),
      description: text("commands.vc.limit.description", "Sets the temporary channel user limit."),
      arguments: [
        {
          name: "number",
          description: text("commands.vc.limit.number", "User limit, zero for none."),
          type: "number",
          required: true,
          min: 0,
          max: 99,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await simpleControl(context, {
          type: "limit",
          value: Number(context.args["number"]),
        });
        return { content: "Channel limit updated.", ephemeral: true };
      },
    },
    {
      path: ["vc", "transfer"],
      summary: text("commands.vc.transfer.summary", "Transfer channel ownership."),
      description: text("commands.vc.transfer.description", "Makes another member the owner."),
      arguments: [
        {
          name: "member",
          description: text("commands.vc.member", "Member id."),
          type: "member",
          required: true,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        if (!context.channelId) {
          throw new Error("This command must run in the temporary channel.");
        }
        await service(context).transfer(
          target(context),
          context.actorId,
          context.channelId,
          String(context.args["member"] ?? ""),
        );
        return { content: "Ownership transferred.", ephemeral: true };
      },
    },
    {
      path: ["vc", "claim"],
      summary: text("commands.vc.claim.summary", "Claim an abandoned channel."),
      description: text("commands.vc.claim.description", "Claims a channel whose owner left."),
      scope: "guild",
      handler: async (context) => {
        if (!context.channelId) {
          throw new Error("This command must run in the temporary channel.");
        }
        await service(context).claim(target(context), context.actorId, context.channelId);
        return { content: "You now own this temporary channel.", ephemeral: true };
      },
    },
    {
      path: ["vc", "delete"],
      summary: text("commands.vc.delete.summary", "Delete your temporary channel."),
      description: text("commands.vc.delete.description", "Deletes the current temporary channel."),
      scope: "guild",
      handler: async (context) => {
        await simpleControl(context, { type: "delete" });
        return { content: "Channel deletion requested.", ephemeral: true };
      },
    },
  ],
  settings: [
    {
      key: "voicemaster.default_name",
      type: "string",
      schema: z.string().min(1).max(100),
      defaultValue: "{user.display_name}'s channel",
      label: text("settings.voicemaster.name.label", "Default channel name"),
      help: text("settings.voicemaster.name.help", "Template used for new temporary channels."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "voicemaster.remember_preferences",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.voicemaster.remember.label", "Remember owner preferences"),
      help: text("settings.voicemaster.remember.help", "Reuses a member's last channel controls."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "voicemaster.empty_grace_seconds",
      type: "duration",
      schema: z.number().int().min(0).max(600),
      defaultValue: 5,
      label: text("settings.voicemaster.grace.label", "Empty-channel grace"),
      help: text(
        "settings.voicemaster.grace.help",
        "Seconds to wait before deleting an empty channel.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "voicemaster.automatic_transfer",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.voicemaster.transfer.label", "Automatic ownership transfer"),
      help: text(
        "settings.voicemaster.transfer.help",
        "Hands ownership to the longest-present member.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "voice.state.update",
      order: 500,
      handler: async (event, context) => {
        const update = event as {
          memberId?: string;
          joinedChannelId?: string | null;
          leftChannelId?: string | null;
        };
        if (update.memberId && update.joinedChannelId) {
          await service(context)
            .joinHub(target(context), update.memberId, update.joinedChannelId)
            .catch((error: unknown) => {
              if (!(error instanceof Error) || !error.message.includes("not a VoiceMaster hub")) {
                throw error;
              }
            });
        }
        if (update.leftChannelId) {
          await service(context).observeChannel(target(context), update.leftChannelId);
        }
      },
    },
    {
      name: "interaction.component",
      order: 700,
      handler: async (event, context) => {
        const interaction = event as {
          actorId?: string;
          channelId?: string;
          action?: VoiceControlAction;
        };
        if (!interaction.actorId || !interaction.channelId || !interaction.action) {
          return;
        }
        await service(context).control(
          target(context),
          interaction.actorId,
          interaction.channelId,
          interaction.action,
        );
      },
    },
  ],
  intents: ["Guilds", "GuildVoiceStates"],
  permissions: ["ManageChannels", "MoveMembers", "ManageRoles"],
  retention: {
    category: "temporary voice state",
    stores: "operational",
    retention: "Live channels reconcile after restart; preferences follow server configuration.",
  },
};
