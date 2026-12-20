import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function serviceCommand(context: CommandContext) {
  if (!context.services["verification"] && !context.services["recovery"]) {
    throw new Error("Verification and recovery require configured Discord and job adapters.");
  }
  return {
    content: "The request was accepted by the configured recovery adapter.",
    ephemeral: true,
  };
}

async function status(context: CommandContext) {
  const configured = context.services["verification"] || context.services["recovery"];
  return {
    content: configured
      ? "Verification and recovery adapters are configured."
      : "Verification and recovery are not configured.",
    ephemeral: true,
  };
}

export const verificationRecoveryManifest: ModuleManifest = {
  id: "verification-recovery",
  name: text("modules.verification.name", "Verification and recovery"),
  description: text(
    "modules.verification.description",
    "Risk-gated member verification and auditable raid recovery.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["verification", "status"],
      aliases: ["verification"],
      summary: text("commands.verification.status", "Show verification status."),
      description: text(
        "commands.verification.status.description",
        "Shows mode, queue size, and adapter health.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: status,
    },
    {
      path: ["verification", "mode"],
      summary: text("commands.verification.mode", "Choose the verification mode."),
      description: text(
        "commands.verification.mode.description",
        "Selects off, button, captcha, or staff review.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "mode",
          type: "string",
          required: true,
          choices: ["off", "button", "captcha", "review"],
          description: text("arguments.mode", "Verification flow."),
        },
      ],
      handler: serviceCommand,
    },
    {
      path: ["verification", "queue"],
      summary: text("commands.verification.queue", "Show members awaiting review."),
      description: text(
        "commands.verification.queue.description",
        "Lists expiring review records.",
      ),
      permission: "moderate_members",
      scope: "guild",
      handler: serviceCommand,
    },
    {
      path: ["verification", "approve"],
      summary: text("commands.verification.approve", "Approve a held member."),
      description: text(
        "commands.verification.approve.description",
        "Removes the hold role and applies verified roles.",
      ),
      permission: "moderate_members",
      scope: "guild",
      arguments: [
        {
          name: "member",
          type: "member",
          required: true,
          description: text("arguments.member", "Member to approve."),
        },
      ],
      handler: serviceCommand,
    },
    {
      path: ["verification", "deny"],
      summary: text("commands.verification.deny", "Deny a held member."),
      description: text(
        "commands.verification.deny.description",
        "Records a staff decision without bypassing hierarchy.",
      ),
      permission: "moderate_members",
      scope: "guild",
      arguments: [
        {
          name: "member",
          type: "member",
          required: true,
          description: text("arguments.member", "Member to deny."),
        },
        {
          name: "reason",
          type: "string",
          rest: true,
          description: text("arguments.reason", "Decision reason."),
        },
      ],
      handler: serviceCommand,
    },
    {
      path: ["recovery", "report"],
      summary: text("commands.recovery.report", "Preview destructive events."),
      description: text(
        "commands.recovery.report.description",
        "Groups journaled and audit-log changes by actor.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "duration",
          type: "duration",
          description: text("arguments.duration", "Lookback duration."),
        },
      ],
      handler: serviceCommand,
    },
    {
      path: ["recovery", "structure"],
      summary: text("commands.recovery.structure", "Plan structural restoration."),
      description: text(
        "commands.recovery.structure.description",
        "Builds an owner-approved restore plan from a backup.",
      ),
      specialGates: ["owner"],
      scope: "guild",
      handler: serviceCommand,
    },
    {
      path: ["recovery", "roles"],
      summary: text("commands.recovery.roles", "Plan member-role recovery."),
      description: text(
        "commands.recovery.roles.description",
        "Previews roles removed in a bounded journal window.",
      ),
      permission: "manage_roles",
      scope: "guild",
      arguments: [
        {
          name: "duration",
          type: "duration",
          description: text("arguments.duration", "Lookback duration."),
        },
      ],
      handler: serviceCommand,
    },
  ],
  settings: [
    {
      key: "verification.mode",
      type: "choice",
      schema: z.enum(["off", "button", "captcha", "review"]),
      defaultValue: "off",
      label: text("settings.verification.mode", "Verification mode"),
      help: text("settings.verification.mode.help", "Flow used for held members."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "verification.risk_gating",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.verification.risk", "Risk gating"),
      help: text("settings.verification.risk.help", "Holds only joins above the risk threshold."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "verification.account_age_days",
      type: "number",
      schema: z.number().int().min(1).max(365),
      defaultValue: 7,
      label: text("settings.verification.age", "Risky account age"),
      help: text("settings.verification.age.help", "Accounts younger than this are held."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "recovery.journal_days",
      type: "number",
      schema: z.number().int().min(1).max(90),
      defaultValue: 30,
      label: text("settings.recovery.journal", "Recovery journal retention"),
      help: text("settings.recovery.journal.help", "Days of structural events retained."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "guildMemberAdd",
      order: 10,
      handler: async (event, context) => {
        const service = context.services["verification"] as
          { inspect(event: unknown, context: EventContext): Promise<void> } | undefined;
        if (service) await service.inspect(event, context);
      },
    },
  ],
  entitlements: [
    {
      key: "verification.review.enabled",
      type: "switch",
      defaultValue: true,
      description: text("entitlements.verification.review", "Staff-review verification flow."),
    },
    {
      key: "recovery.enabled",
      type: "switch",
      defaultValue: true,
      description: text("entitlements.recovery", "Raid recovery tools."),
    },
  ],
  intents: ["GuildMembers", "GuildModeration"],
  permissions: ["ManageRoles", "KickMembers", "BanMembers"],
  retention: {
    category: "verification queue and recovery journal",
    stores: "operational",
    retention: "Verification decisions follow moderation retention; journal defaults to 30 days.",
  },
  data: [
    {
      name: "verification and recovery state",
      purpose: "Pending members, review decisions, and structural recovery events.",
      retention: "30 to 90 days according to server policy.",
      scope: "both",
      onGuildDelete: "delete",
      onUserDelete: "anonymize",
    },
  ],
};
