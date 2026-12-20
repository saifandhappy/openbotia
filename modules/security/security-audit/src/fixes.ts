import type { AuditFinding } from "./audit.js";

export interface AuditFixPlan {
  readonly id: string;
  readonly findingId: string;
  readonly action:
    | "set_discord_mfa"
    | "set_verification_level"
    | "set_content_filter"
    | "set_default_notifications"
    | "remove_everyone_dangerous_permissions"
    | "enable_antinuke"
    | "enable_antiraid"
    | "remove_stale_whitelist"
    | "create_backup"
    | "enable_webhook_firewall";
  readonly changesDiscordState: boolean;
  readonly instructions: string;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "restore_previous_settings" | "restore_previous_permissions";
  }>;
}

const fixes = {
  "discord.moderator_2fa": "set_discord_mfa",
  "discord.verification_level": "set_verification_level",
  "discord.explicit_content_filter": "set_content_filter",
  "discord.default_notifications": "set_default_notifications",
  "roles.everyone_dangerous": "remove_everyone_dangerous_permissions",
  "protection.antinuke": "enable_antinuke",
  "protection.antiraid": "enable_antiraid",
  "protection.stale_whitelist": "remove_stale_whitelist",
  "protection.backup": "create_backup",
  "channels.webhook_firewall": "enable_webhook_firewall",
} as const satisfies Readonly<Record<string, AuditFixPlan["action"]>>;

export type AuditFixId = keyof typeof fixes;

export function planAuditFix(finding: AuditFinding): AuditFixPlan {
  if (finding.status !== "fail") {
    throw new Error("Only failed audit findings can be fixed.");
  }
  const action = fixes[finding.id as AuditFixId];
  if (!finding.fixable || action === undefined) {
    throw new Error(`Audit finding "${finding.id}" requires a manual fix.`);
  }
  const changesDiscordState =
    action === "set_discord_mfa" ||
    action === "set_verification_level" ||
    action === "set_content_filter" ||
    action === "set_default_notifications" ||
    action === "remove_everyone_dangerous_permissions";
  const id = `audit-fix:${finding.id}:${action}`;
  return {
    id,
    findingId: finding.id,
    action,
    changesDiscordState,
    instructions: finding.recommendation,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback:
        action === "remove_everyone_dangerous_permissions"
          ? "restore_previous_permissions"
          : "restore_previous_settings",
    },
  };
}

export function acceptAuditFix(plan: AuditFixPlan, confirmation: string): AuditFixPlan {
  if (confirmation !== plan.guard.confirmation) {
    throw new Error("Audit fix requires the exact plan confirmation.");
  }
  return plan;
}
