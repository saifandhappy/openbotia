import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import type { Guild, GuildBasedChannel, GuildMember, PermissionResolvable, Role } from "discord.js";

import { authorizeCommand, checkHierarchy, normalizePermissionKey } from "@openbotia/core";
import type {
  CommandAuthorizationFacts,
  CommandDefinition,
  PermissionDecision,
  PermissionPrincipal,
  RoleGrantReader,
} from "@openbotia/core";

const PERMISSIONS: Readonly<Record<string, bigint>> = {
  administrator: PermissionFlagsBits.Administrator,
  manage_guild: PermissionFlagsBits.ManageGuild,
  manage_channels: PermissionFlagsBits.ManageChannels,
  manage_roles: PermissionFlagsBits.ManageRoles,
  manage_messages: PermissionFlagsBits.ManageMessages,
  view_audit_log: PermissionFlagsBits.ViewAuditLog,
  view_guild_insights: PermissionFlagsBits.ViewGuildInsights,
  manage_webhooks: PermissionFlagsBits.ManageWebhooks,
  manage_guild_expressions: PermissionFlagsBits.ManageGuildExpressions,
  create_guild_expressions: PermissionFlagsBits.CreateGuildExpressions,
  manage_events: PermissionFlagsBits.ManageEvents,
  create_events: PermissionFlagsBits.CreateEvents,
  create_instant_invite: PermissionFlagsBits.CreateInstantInvite,
  change_nickname: PermissionFlagsBits.ChangeNickname,
  manage_nicknames: PermissionFlagsBits.ManageNicknames,
  kick_members: PermissionFlagsBits.KickMembers,
  ban_members: PermissionFlagsBits.BanMembers,
  moderate_members: PermissionFlagsBits.ModerateMembers,
  mention_everyone: PermissionFlagsBits.MentionEveryone,
  view_channel: PermissionFlagsBits.ViewChannel,
  send_messages: PermissionFlagsBits.SendMessages,
  send_messages_in_threads: PermissionFlagsBits.SendMessagesInThreads,
  create_public_threads: PermissionFlagsBits.CreatePublicThreads,
  create_private_threads: PermissionFlagsBits.CreatePrivateThreads,
  manage_threads: PermissionFlagsBits.ManageThreads,
  embed_links: PermissionFlagsBits.EmbedLinks,
  attach_files: PermissionFlagsBits.AttachFiles,
  add_reactions: PermissionFlagsBits.AddReactions,
  use_external_emojis: PermissionFlagsBits.UseExternalEmojis,
  use_external_stickers: PermissionFlagsBits.UseExternalStickers,
  read_message_history: PermissionFlagsBits.ReadMessageHistory,
  send_tts_messages: PermissionFlagsBits.SendTTSMessages,
  send_voice_messages: PermissionFlagsBits.SendVoiceMessages,
  send_polls: PermissionFlagsBits.SendPolls,
  use_application_commands: PermissionFlagsBits.UseApplicationCommands,
  connect: PermissionFlagsBits.Connect,
  speak: PermissionFlagsBits.Speak,
  stream: PermissionFlagsBits.Stream,
  use_vad: PermissionFlagsBits.UseVAD,
  priority_speaker: PermissionFlagsBits.PrioritySpeaker,
  mute_members: PermissionFlagsBits.MuteMembers,
  deafen_members: PermissionFlagsBits.DeafenMembers,
  move_members: PermissionFlagsBits.MoveMembers,
  use_soundboard: PermissionFlagsBits.UseSoundboard,
  use_external_sounds: PermissionFlagsBits.UseExternalSounds,
  request_to_speak: PermissionFlagsBits.RequestToSpeak,
  use_embedded_activities: PermissionFlagsBits.UseEmbeddedActivities,
};

export function resolvePermission(name: string): PermissionResolvable | undefined {
  return PERMISSIONS[normalizePermissionKey(name)];
}

export function canRunCommand(
  command: CommandDefinition,
  member: GuildMember,
  facts: CommandAuthorizationFacts = {},
): boolean {
  return commandPermissionDecision(command, member, facts).allowed;
}

export function commandPermissionDecision(
  command: CommandDefinition,
  member: GuildMember,
  facts: CommandAuthorizationFacts = {},
): PermissionDecision {
  return authorizeCommand(command, permissionPrincipal(member), facts);
}

export function missingBotPermissions(
  command: CommandDefinition,
  member: GuildMember,
  channel?: GuildBasedChannel,
): readonly string[] {
  const bot = member.guild.members.me;
  if (!bot) {
    return command.botPermissions ?? [];
  }

  return (command.botPermissions ?? []).filter((permission) => {
    const resolved = resolvePermission(permission);
    if (resolved === undefined) {
      return true;
    }
    return channel && "permissionsFor" in channel
      ? !channel.permissionsFor(bot).has(resolved)
      : !bot.permissions.has(resolved);
  });
}

export function discordMemberHierarchy(
  actor: GuildMember,
  target: GuildMember,
  bot: GuildMember | null = actor.guild.members.me,
): PermissionDecision {
  if (!bot) {
    return {
      allowed: false,
      code: "hierarchy",
      reason: "The bot member is not cached.",
    };
  }
  return checkHierarchy({
    actor: hierarchyMember(actor),
    bot: hierarchyMember(bot),
    target: hierarchyMember(target),
  });
}

export function discordRoleHierarchy(
  actor: GuildMember,
  role: Role,
  bot: GuildMember | null = actor.guild.members.me,
): PermissionDecision {
  if (!bot) {
    return {
      allowed: false,
      code: "hierarchy",
      reason: "The bot member is not cached.",
    };
  }
  return checkHierarchy({
    actor: hierarchyMember(actor),
    bot: hierarchyMember(bot),
    role: {
      id: role.id,
      position: role.position,
      managed: role.managed,
    },
  });
}

export function permissionPrincipal(
  member: GuildMember,
  overrides: Partial<PermissionPrincipal> = {},
): PermissionPrincipal {
  return {
    id: member.id,
    roleIds: [...member.roles.cache.keys()],
    permissions: new Set(
      Object.entries(PERMISSIONS)
        .filter(([, bit]) => member.permissions.has(bit))
        .map(([key]) => key),
    ),
    isOwner: member.id === member.guild.ownerId,
    isAdministrator: member.permissions.has(PermissionsBitField.Flags.Administrator),
    ...overrides,
  };
}

function hierarchyMember(member: GuildMember) {
  return {
    id: member.id,
    ownerId: member.guild.ownerId,
    botId: member.guild.members.me?.id ?? "",
    highestRolePosition: member.roles.highest.position,
    isOwner: member.id === member.guild.ownerId,
  };
}

export function discordRoleGrantReader(guild: Guild): RoleGrantReader {
  return {
    async roleGrantHierarchy(guildId, memberId, roleIds) {
      if (guild.id !== guildId) throw new Error("Role grant belongs to another server.");
      const [roles, member, bot] = await Promise.all([
        guild.roles.fetch(),
        guild.members.fetch({ user: memberId, force: true }),
        guild.members.fetchMe({ force: true }),
      ]);
      return {
        memberPosition: member.roles.highest.position,
        botPosition: bot.roles.highest.position,
        roles: roleIds.map((id) => {
          const role = roles.get(id);
          if (!role) throw new Error("Unknown role.");
          if (
            role.permissions.any([
              PermissionFlagsBits.Administrator,
              PermissionFlagsBits.ManageRoles,
              PermissionFlagsBits.KickMembers,
              PermissionFlagsBits.BanMembers,
            ])
          )
            throw new Error("Privileged roles cannot be self-assigned.");
          return { id, position: role.position, managed: role.managed };
        }),
      };
    },
  };
}
