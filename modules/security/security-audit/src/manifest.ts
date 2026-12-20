import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function configured(context: CommandContext) {
  if (!context.services["securityAudit"]) {
    throw new Error("The security audit requires the configured Discord evidence adapter.");
  }
  return { content: "The security audit request was accepted.", ephemeral: true };
}

export const securityAuditManifest: ModuleManifest = {
  id: "security-audit",
  name: text("modules.securityAudit.name", "Security audit"),
  description: text(
    "modules.securityAudit.description",
    "Read-only safety scoring, evidence, and confirmation-gated fixes.",
  ),
  defaultEnabled: true,
  commands: [
    {
      path: ["audit", "run"],
      aliases: ["audit"],
      summary: text("commands.audit.run", "Run a server security audit."),
      description: text(
        "commands.audit.run.description",
        "Scores protection, role, channel, bot, and permission evidence.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: configured,
    },
    {
      path: ["audit", "details"],
      summary: text("commands.audit.details", "Explain an audit finding."),
      description: text(
        "commands.audit.details.description",
        "Shows the evidence and one-line remediation.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "check",
          type: "string",
          required: true,
          description: text("arguments.check", "Audit check id."),
        },
      ],
      handler: configured,
    },
    {
      path: ["audit", "fix"],
      summary: text("commands.audit.fix", "Plan a safe audit fix."),
      description: text(
        "commands.audit.fix.description",
        "Only applies low-risk internal settings without confirmation; Discord changes require it.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "check",
          type: "string",
          required: true,
          description: text("arguments.check", "Audit check id."),
        },
      ],
      handler: configured,
    },
    {
      path: ["audit", "schedule"],
      summary: text("commands.audit.schedule", "Schedule security audits."),
      description: text(
        "commands.audit.schedule.description",
        "Posts weekly or monthly when the score changes or a critical finding exists.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "schedule",
          type: "string",
          required: true,
          choices: ["weekly", "monthly", "off"],
          description: text("arguments.schedule", "Audit frequency."),
        },
        {
          name: "channel",
          type: "channel",
          description: text("arguments.channel", "Staff report channel."),
        },
      ],
      handler: configured,
    },
    {
      path: ["audit", "ignore"],
      summary: text("commands.audit.ignore", "Ignore an accepted risk."),
      description: text(
        "commands.audit.ignore.description",
        "Records a reason and removes the check from score calculation.",
      ),
      permission: "administrator",
      scope: "guild",
      arguments: [
        {
          name: "check",
          type: "string",
          required: true,
          description: text("arguments.check", "Audit check id."),
        },
        {
          name: "reason",
          type: "string",
          required: true,
          rest: true,
          maxLength: 500,
          description: text("arguments.reason", "Risk acceptance reason."),
        },
      ],
      handler: configured,
    },
  ],
  settings: [
    {
      key: "security_audit.schedule",
      type: "choice",
      schema: z.enum(["off", "weekly", "monthly"]),
      defaultValue: "off",
      label: text("settings.securityAudit.schedule", "Audit schedule"),
      help: text(
        "settings.securityAudit.schedule.help",
        "Posts changed or critical audit results.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  jobs: [
    {
      type: "security_audit.run",
      queue: "maintenance",
      description: text("jobs.securityAudit.run", "Run a scheduled security audit."),
      maxAttempts: 3,
    },
  ],
  intents: ["Guilds", "GuildMembers", "GuildModeration", "GuildWebhooks"],
  permissions: ["ViewAuditLog", "ManageGuild", "ManageRoles", "ManageChannels"],
  retention: {
    category: "security audit history",
    stores: "operational",
    retention: "Retains a short trend history and the operator-defined ignored findings.",
  },
  data: [
    {
      name: "audit results and ignored checks",
      purpose: "Security trend display and recorded accepted risks.",
      retention: "Short server-configured history.",
      scope: "guild",
      onGuildDelete: "delete",
      onUserDelete: "retain",
    },
  ],
};
