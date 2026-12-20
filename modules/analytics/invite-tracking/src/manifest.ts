import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { InviteTrackingService } from "./service.js";
import type { InviteJoinInput } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const INVITE_TRACKING_SERVICE = "invite-tracking.service";

function service(context: CommandContext | EventContext): InviteTrackingService {
  const value = context.services[INVITE_TRACKING_SERVICE];
  if (!(value instanceof InviteTrackingService)) {
    throw new Error("The invite-tracking service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const inviteTrackingManifest: ModuleManifest = {
  id: "invite-tracking",
  name: text("modules.invite-tracking.name", "Invite tracking"),
  description: text(
    "modules.invite-tracking.description",
    "Best-effort invite attribution, net totals and invite reward roles.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["invites", "summary"],
      aliases: ["invitedby"],
      summary: text("commands.invites.summary", "Show invite totals."),
      description: text(
        "commands.invites.description",
        "Shows joined, left, fake, bonus and net totals.",
      ),
      arguments: [
        {
          name: "member",
          description: text("commands.invites.member", "Member id; defaults to you."),
          type: "member",
        },
      ],
      scope: "guild",
      handler: async (context) => {
        const totals = await service(context).totals(
          target(context),
          String(context.args["member"] ?? context.actorId),
        );
        return {
          content: `<@${totals.memberId}> has ${totals.net} net invites (${totals.joined} joined, ${totals.left} left, ${totals.fake} fake, ${totals.bonus >= 0 ? "+" : ""}${totals.bonus} bonus).`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["invited"],
      summary: text("commands.invited.summary", "Show who invited a member."),
      description: text(
        "commands.invited.description",
        "Shows the most recent attribution for a member.",
      ),
      arguments: [
        {
          name: "member",
          description: text("commands.invited.member", "Member id; defaults to you."),
          type: "member",
        },
      ],
      scope: "guild",
      handler: async (context) => {
        const join = await service(context).invitedBy(
          target(context),
          String(context.args["member"] ?? context.actorId),
        );
        return {
          content: !join
            ? "No join attribution is stored."
            : join.source === "invite" && join.inviterId
              ? `<@${join.memberId}> was invited by <@${join.inviterId}> with \`${join.inviteCode}\`.`
              : `<@${join.memberId}> joined via ${join.source}.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["invites", "leaderboard"],
      summary: text("commands.invites.leaderboard.summary", "Show the invite leaderboard."),
      description: text(
        "commands.invites.leaderboard.description",
        "Ranks members by net invites.",
      ),
      scope: "guild",
      handler: async (context) => {
        const rows = await service(context).leaderboard(target(context));
        return {
          content:
            rows
              .map((row, index) => `${index + 1}. <@${row.memberId}> — ${row.net} net`)
              .join("\n") || "No successful invite attribution is stored.",
          ephemeral: true,
        };
      },
    },
    {
      path: ["invites", "bonus"],
      summary: text("commands.invites.bonus.summary", "Adjust bonus invites."),
      description: text(
        "commands.invites.bonus.description",
        "Adds or removes a member's bonus total.",
      ),
      arguments: [
        {
          name: "member",
          description: text("commands.invites.member", "Member id."),
          type: "member",
          required: true,
        },
        {
          name: "amount",
          description: text("commands.invites.amount", "Positive or negative adjustment."),
          type: "number",
          required: true,
          min: -1_000_000,
          max: 1_000_000,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const totals = await service(context).bonus(
          target(context),
          String(context.args["member"] ?? ""),
          Number(context.args["amount"]),
        );
        return {
          content: `<@${totals.memberId}> now has ${totals.net} net invites.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["invites", "role", "add"],
      summary: text("commands.invites.role.add.summary", "Add an invite reward."),
      description: text(
        "commands.invites.role.add.description",
        "Awards a safe role at a net threshold.",
      ),
      arguments: [
        {
          name: "count",
          description: text("commands.invites.count", "Net invite threshold."),
          type: "number",
          required: true,
          min: 0,
        },
        {
          name: "role",
          description: text("commands.invites.role", "Role id."),
          type: "role",
          required: true,
        },
      ],
      permission: "manage_roles",
      scope: "guild",
      handler: async (context) => {
        await service(context).addReward(target(context), {
          threshold: Number(context.args["count"]),
          roleId: String(context.args["role"] ?? ""),
        });
        return { content: "Invite reward added.", ephemeral: true };
      },
    },
  ],
  settings: [
    {
      key: "invite-tracking.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.invite-tracking.enabled.label", "Track invites"),
      help: text("settings.invite-tracking.enabled.help", "Enables best-effort join attribution."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "invite-tracking.fake_account_age_days",
      type: "number",
      schema: z.number().int().min(0).max(365),
      defaultValue: 7,
      label: text("settings.invite-tracking.age.label", "Fake-account age"),
      help: text("settings.invite-tracking.age.help", "Young-account joins count as fake."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "invite-tracking.count_rejoins",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.invite-tracking.rejoins.label", "Count rejoins"),
      help: text("settings.invite-tracking.rejoins.help", "Treats repeat joins as normal."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "guild.member.add",
      order: 500,
      handler: async (event, context) => {
        await service(context).memberJoined(target(context), event as InviteJoinInput);
      },
    },
    {
      name: "guild.member.remove",
      order: 500,
      handler: async (event, context) => {
        const removed = event as { memberId?: string };
        if (removed.memberId) {
          await service(context).memberLeft(target(context), removed.memberId);
        }
      },
    },
    {
      name: "invite.create",
      order: 700,
      handler: async (_event, context) => {
        await service(context).refresh(target(context));
      },
    },
    {
      name: "invite.delete",
      order: 700,
      handler: async (_event, context) => {
        await service(context).refresh(target(context));
      },
    },
  ],
  intents: ["Guilds", "GuildMembers", "GuildInvites"],
  permissions: ["ManageGuild", "ManageRoles"],
  retention: {
    category: "member relationships",
    stores: "operational",
    retention: "Invite attribution is included in member exports and erasure requests.",
  },
};
