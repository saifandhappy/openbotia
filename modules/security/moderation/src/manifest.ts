import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import type { ModerationAuthority, ModerationService } from "./service.js";
import { parseModerationDuration } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext): ModerationService {
  const value = context.services["moderation"];
  if (!value) {
    throw new Error("Moderation is unavailable because its Discord gateway is not configured.");
  }
  return value as ModerationService;
}

function authority(context: CommandContext, targetId: string): ModerationAuthority {
  const raw = context.services["authority"];
  if (!raw || typeof raw !== "object") {
    throw new Error("Moderation authority data is unavailable from the Discord runtime.");
  }
  const value = raw as Partial<ModerationAuthority>;
  if (
    value.actorId !== context.actorId ||
    value.targetId !== targetId ||
    value.botId !== context.botId ||
    value.isGuildMember !== true ||
    value.ownerId === undefined ||
    value.botId === undefined ||
    value.actorRank === undefined ||
    value.targetRank === undefined ||
    value.botRank === undefined
  ) {
    throw new Error("Moderation authority data is incomplete; refusing the action.");
  }
  return {
    actorId: context.actorId,
    targetId,
    ownerId: value.ownerId,
    botId: value.botId,
    actorRank: value.actorRank,
    targetRank: value.targetRank,
    botRank: value.botRank,
    isGuildMember: true,
  };
}

function scope(context: CommandContext) {
  if (!context.guildId) throw new Error("Moderation commands require a server.");
  return { botId: context.botId, guildId: context.guildId, moderatorId: context.actorId };
}

function reason(context: CommandContext): string {
  return String(context.args["reason"] ?? "No reason provided.");
}

async function ban(context: CommandContext) {
  const targetId = String(context.args["user"] ?? "");
  const durationValue = context.flags["time"];
  const durationMs = durationValue ? parseModerationDuration(String(durationValue)) : undefined;
  const hard = context.flags["hard"] === true;
  const soft = context.flags["soft"] === true;
  let record;
  if (hard) {
    record = await service(context).hardBan(
      scope(context),
      targetId,
      reason(context),
      authority(context, targetId),
      context.services["antinukeAdmin"] === true || context.services["owner"] === true,
    );
  } else if (soft) {
    record = await service(context).softBan(
      scope(context),
      targetId,
      reason(context),
      authority(context, targetId),
    );
  } else {
    record = await service(context).ban(
      scope(context),
      targetId,
      reason(context),
      authority(context, targetId),
      {
        ...(durationMs ? { durationMs } : {}),
        ...(typeof context.flags["delete"] === "number"
          ? { deleteMessageSeconds: context.flags["delete"] * 24 * 60 * 60 }
          : {}),
      },
    );
  }
  return { content: `Created case #${record.number}: ${record.action} ${targetId}.` };
}

async function memberAction(context: CommandContext, action: "kick" | "timeout" | "jail") {
  const targetId = String(context.args["member"] ?? "");
  if (action === "kick") {
    const record = await service(context).kick(
      scope(context),
      targetId,
      reason(context),
      authority(context, targetId),
    );
    return { content: `Created case #${record.number}: kicked ${targetId}.` };
  }
  const duration = context.args["duration"];
  const durationToken = typeof duration === "string" ? duration : undefined;
  const durationMs =
    typeof duration === "number"
      ? duration
      : durationToken && /^\d+(?:\.\d+)?[wdhms](?:\d+(?:\.\d+)?[wdhms])*$/iu.test(durationToken)
        ? parseModerationDuration(durationToken)
        : undefined;
  const suppliedReason = durationToken && durationMs === undefined ? durationToken : "";
  const record =
    action === "timeout"
      ? await service(context).timeout(
          scope(context),
          targetId,
          durationMs ?? 60_000,
          suppliedReason ? `${suppliedReason} ${reason(context)}`.trim() : reason(context),
          authority(context, targetId),
        )
      : await service(context).jail(
          scope(context),
          targetId,
          suppliedReason ? `${suppliedReason} ${reason(context)}`.trim() : reason(context),
          authority(context, targetId),
          durationMs,
        );
  return { content: `Created case #${record.number}: ${action} ${targetId}.` };
}

async function warn(context: CommandContext) {
  const targetId = String(context.args["member"] ?? "");
  const record = await service(context).warn(
    scope(context),
    targetId,
    reason(context),
    authority(context, targetId),
  );
  return { content: `Warning recorded as case #${record.number}.` };
}

async function unban(context: CommandContext) {
  const userId = String(context.args["user"] ?? "");
  const removeHard = context.flags["hard"] === true;
  if (removeHard) {
    await service(context).removeHardBan(
      scope(context),
      userId,
      reason(context),
      context.services["owner"] === true || context.services["antinukeAdmin"] === true,
    );
    return { content: `Removed hard ban for ${userId}.` };
  }
  const record = await service(context).unban(scope(context), userId, reason(context));
  return { content: `Created case #${record.number}: unbanned ${userId}.` };
}

async function unjail(context: CommandContext) {
  const record = await service(context).unjail(
    scope(context),
    String(context.args["member"] ?? ""),
    reason(context),
  );
  return { content: `Created case #${record.number}: member unjailed.` };
}

async function purge(context: CommandContext) {
  const amount = Number(context.args["amount"] ?? 100);
  const kind = String(context.flags["kind"] ?? "all");
  const record = await service(context).purge(
    scope(context),
    String(context.channelId ?? context.args["channel"] ?? ""),
    amount,
    {
      ...(context.args["user"] ? { authorId: String(context.args["user"]) } : {}),
      kind: kind as "bots" | "humans" | "attachments" | "links" | "all",
      includesPinned: context.flags["pinned"] === true,
    },
  );
  return {
    content: `Created case #${record.number}: ${String(record.details?.["deleted"] ?? 0)} messages deleted.`,
  };
}

async function lockdown(context: CommandContext, locked: boolean) {
  const channelId = String(context.flags["channel"] ?? context.channelId ?? "");
  const record = await service(context).lockdown(
    scope(context),
    channelId,
    locked,
    reason(context),
  );
  return { content: `Created case #${record.number}: channel ${locked ? "locked" : "unlocked"}.` };
}

async function history(context: CommandContext) {
  const records = await service(context).cases(
    context.botId,
    context.guildId ?? "",
    context.args["user"] ? String(context.args["user"]) : undefined,
  );
  const content =
    records.length === 0
      ? "No moderation cases were found."
      : records
          .slice(0, 10)
          .map(
            (record) =>
              `#${record.number} ${record.action} <@${record.targetId}> — ${record.reason}`,
          )
          .join("\n");
  return { content, ephemeral: context.transport === "slash" };
}

async function changeReason(context: CommandContext) {
  const record = await service(context).changeReason(
    context.botId,
    context.guildId ?? "",
    String(context.args["id"] ?? ""),
    reason(context),
  );
  return { content: `Case #${record.number} reason updated.`, ephemeral: true };
}

export const moderationManifest: ModuleManifest = {
  id: "moderation",
  name: text("modules.moderation.name", "Moderation"),
  description: text(
    "modules.moderation.description",
    "Cases, punishments, cleanup, jail and lockdown.",
  ),
  defaultEnabled: true,
  intents: ["GuildMembers", "GuildModeration"],
  permissions: ["BanMembers", "KickMembers", "ModerateMembers", "ManageChannels"],
  retention: {
    category: "moderation records",
    stores: "operational",
    retention:
      "Cases follow the operator's moderation retention period; jail state expires when restored.",
  },
  commands: [
    {
      path: ["moderation", "ban"],
      aliases: ["ban"],
      summary: text("commands.moderation.ban", "Ban a user."),
      description: text("commands.moderation.ban.description", "Bans a user and records a case."),
      permission: "ban_members",
      botPermissions: ["ban_members"],
      scope: "guild",
      arguments: [
        {
          name: "user",
          type: "user",
          required: true,
          description: text("args.user", "User to ban."),
        },
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("args.reason", "Audit-log reason."),
        },
      ],
      flags: [
        {
          name: "time",
          type: "string",
          description: text("flags.time", "Automatic unban duration."),
        },
        {
          name: "soft",
          type: "boolean",
          description: text("flags.soft", "Ban and unban immediately."),
        },
        {
          name: "hard",
          type: "boolean",
          description: text("flags.hard", "Enforce the ban if lifted."),
        },
        {
          name: "delete",
          type: "number",
          min: 0,
          max: 7,
          description: text("flags.delete", "Delete recent messages, in days."),
        },
      ],
      handler: ban,
    },
    {
      path: ["moderation", "unban"],
      aliases: ["unban"],
      summary: text("commands.moderation.unban", "Unban a user."),
      description: text(
        "commands.moderation.unban.description",
        "Lifts a ban unless it is hard-banned.",
      ),
      permission: "ban_members",
      botPermissions: ["ban_members"],
      scope: "guild",
      arguments: [
        {
          name: "user",
          type: "user",
          required: true,
          description: text("args.user", "User to unban."),
        },
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("args.reason", "Audit-log reason."),
        },
      ],
      flags: [
        {
          name: "hard",
          type: "boolean",
          description: text("flags.hard", "Also remove a hard ban."),
        },
      ],
      handler: unban,
    },
    {
      path: ["moderation", "kick"],
      aliases: ["kick"],
      summary: text("commands.moderation.kick", "Kick a member."),
      description: text(
        "commands.moderation.kick.description",
        "Kicks a member and records a case.",
      ),
      permission: "kick_members",
      botPermissions: ["kick_members"],
      scope: "guild",
      arguments: [
        {
          name: "member",
          type: "member",
          required: true,
          description: text("args.member", "Member to kick."),
        },
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("args.reason", "Audit-log reason."),
        },
      ],
      handler: (context) => memberAction(context, "kick"),
    },
    {
      path: ["moderation", "timeout"],
      aliases: ["timeout"],
      summary: text("commands.moderation.timeout", "Timeout a member."),
      description: text(
        "commands.moderation.timeout.description",
        "Times out a member for at most 28 days.",
      ),
      permission: "moderate_members",
      botPermissions: ["moderate_members"],
      scope: "guild",
      arguments: [
        {
          name: "member",
          type: "member",
          required: true,
          description: text("args.member", "Member to timeout."),
        },
        {
          name: "duration",
          type: "duration",
          required: true,
          description: text("args.duration", "Timeout duration."),
        },
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("args.reason", "Audit-log reason."),
        },
      ],
      handler: (context) => memberAction(context, "timeout"),
    },
    {
      path: ["moderation", "warn"],
      aliases: ["warn"],
      summary: text("commands.moderation.warn", "Warn a member."),
      description: text(
        "commands.moderation.warn.description",
        "Stores a warning in the member's case history.",
      ),
      permission: "moderate_members",
      scope: "guild",
      arguments: [
        {
          name: "member",
          type: "member",
          required: true,
          description: text("args.member", "Member to warn."),
        },
        {
          name: "reason",
          type: "string",
          required: true,
          rest: true,
          description: text("args.reason", "Warning reason."),
        },
      ],
      handler: warn,
    },
    {
      path: ["moderation", "jail"],
      aliases: ["jail"],
      summary: text("commands.moderation.jail", "Jail a member."),
      description: text(
        "commands.moderation.jail.description",
        "Stores roles and applies the jailed role.",
      ),
      permission: "manage_roles",
      botPermissions: ["manage_roles"],
      scope: "guild",
      arguments: [
        {
          name: "member",
          type: "member",
          required: true,
          description: text("args.member", "Member to jail."),
        },
        {
          name: "duration",
          type: "string",
          description: text("args.duration", "Optional jail duration."),
        },
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("args.reason", "Audit-log reason."),
        },
      ],
      handler: (context) => memberAction(context, "jail"),
    },
    {
      path: ["moderation", "unjail"],
      aliases: ["unjail"],
      summary: text("commands.moderation.unjail", "Restore a jailed member."),
      description: text(
        "commands.moderation.unjail.description",
        "Restores the role snapshot taken by jail.",
      ),
      permission: "manage_roles",
      botPermissions: ["manage_roles"],
      scope: "guild",
      arguments: [
        {
          name: "member",
          type: "member",
          required: true,
          description: text("args.member", "Member to restore."),
        },
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("args.reason", "Audit-log reason."),
        },
      ],
      handler: unjail,
    },
    {
      path: ["moderation", "purge"],
      aliases: ["purge"],
      summary: text("commands.moderation.purge", "Delete recent messages."),
      description: text(
        "commands.moderation.purge.description",
        "Deletes up to 1,000 matching messages.",
      ),
      permission: "manage_messages",
      botPermissions: ["manage_messages"],
      scope: "guild",
      arguments: [
        {
          name: "amount",
          type: "number",
          required: true,
          min: 1,
          max: 1000,
          description: text("args.amount", "Message count."),
        },
        { name: "user", type: "user", description: text("args.user", "Optional author filter.") },
      ],
      flags: [
        {
          name: "kind",
          type: "string",
          choices: ["all", "bots", "humans", "attachments", "links"],
          description: text("flags.kind", "Message kind."),
        },
        {
          name: "pinned",
          type: "boolean",
          description: text("flags.pinned", "Include pinned messages."),
        },
      ],
      handler: purge,
    },
    {
      path: ["moderation", "lockdown"],
      aliases: ["lockdown"],
      summary: text("commands.moderation.lockdown", "Lock a channel."),
      description: text(
        "commands.moderation.lockdown.description",
        "Denies sending in one channel.",
      ),
      permission: "manage_channels",
      botPermissions: ["manage_channels"],
      scope: "guild",
      arguments: [
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("args.reason", "Audit-log reason."),
        },
      ],
      flags: [
        {
          name: "channel",
          type: "string",
          description: text("flags.channel", "Channel to lock."),
        },
      ],
      handler: (context) => lockdown(context, true),
    },
    {
      path: ["moderation", "unlock"],
      aliases: ["unlockdown"],
      summary: text("commands.moderation.unlock", "Unlock a channel."),
      description: text(
        "commands.moderation.unlock.description",
        "Restores sending in one channel.",
      ),
      permission: "manage_channels",
      botPermissions: ["manage_channels"],
      scope: "guild",
      arguments: [
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("args.reason", "Audit-log reason."),
        },
      ],
      flags: [
        {
          name: "channel",
          type: "string",
          description: text("flags.channel", "Channel to unlock."),
        },
      ],
      handler: (context) => lockdown(context, false),
    },
    {
      path: ["moderation", "history"],
      aliases: ["history"],
      summary: text("commands.moderation.history", "Show moderation cases."),
      description: text(
        "commands.moderation.history.description",
        "Lists recent cases for a target.",
      ),
      permission: "moderate_members",
      scope: "guild",
      arguments: [
        { name: "user", type: "user", description: text("args.user", "Optional target user.") },
      ],
      handler: history,
    },
    {
      path: ["moderation", "case-reason"],
      aliases: ["case reason"],
      summary: text("commands.moderation.caseReason", "Change a case reason."),
      description: text(
        "commands.moderation.caseReason.description",
        "Updates a stored case reason.",
      ),
      permission: "moderate_members",
      scope: "guild",
      arguments: [
        { name: "id", type: "string", required: true, description: text("args.id", "Case id.") },
        {
          name: "reason",
          type: "string",
          required: true,
          rest: true,
          description: text("args.reason", "New reason."),
        },
      ],
      handler: changeReason,
    },
  ],
  settings: [
    {
      key: "moderation.require_reason",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.moderation.requireReason", "Require moderation reasons"),
      help: text("settings.moderation.requireReasonHelp", "Reject actions without a reason."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "moderation.jailed_role",
      type: "role",
      schema: z.string().regex(/^\d*$/u),
      defaultValue: "",
      label: text("settings.moderation.jailRole", "Jailed role"),
      help: text("settings.moderation.jailRoleHelp", "Role applied while a member is jailed."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "moderation.dm_target",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.moderation.dmTarget", "DM moderation targets"),
      help: text("settings.moderation.dmTargetHelp", "Try to notify targets after an action."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "guildBanRemove",
      order: 10,
      handler: async (event: unknown, context: EventContext) => {
        const value = event as { userId?: string } | undefined;
        if (!context.guildId || !value?.userId) return;
        const implementation = context.services["moderation"];
        if (!implementation) {
          throw new Error(
            "Cannot enforce hard bans because the moderation service is unavailable.",
          );
        }
        await (implementation as ModerationService).onBanRemoved(
          { botId: context.botId, guildId: context.guildId, moderatorId: context.botId },
          value.userId,
        );
      },
    },
  ],
};
