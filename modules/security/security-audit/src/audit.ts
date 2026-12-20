export type AuditSeverity = "critical" | "high" | "medium" | "low";
export type AuditStatus = "pass" | "fail" | "not_applicable" | "could_not_check";

export interface AuditEvidence {
  readonly guildId: string;
  readonly memberCount: number;
  readonly moderator2faEnabled: boolean | null;
  readonly verificationLevel: number | null;
  readonly explicitContentFilter: number | null;
  readonly defaultNotifications: "all" | "mentions" | null;
  readonly everyoneHasDangerousPermission: boolean | null;
  readonly administratorMemberCount: number | null;
  readonly administratorBots: readonly Readonly<{ id: string; whitelisted: boolean }>[];
  readonly dangerousRoleBelowSelfAssignable: boolean | null;
  readonly mentionEveryoneGrantedBroadly: boolean | null;
  readonly botRolePosition: number | null;
  readonly highestRoleToProtect: number | null;
  readonly missingBotPermissions: readonly string[];
  readonly antinukeEnabled: boolean;
  readonly antinukeKeyModulesEnabled: boolean;
  readonly antiraidEnabled: boolean;
  readonly trustedAdminCount: number;
  readonly staleWhitelistCount: number;
  readonly lastBackupAt: number | null;
  readonly now: number;
  readonly logChannelConfigured: boolean;
  readonly logChannelVisibleToEveryone: boolean | null;
  readonly publicWebhooks: number | null;
  readonly webhookFirewallEnabled: boolean;
  readonly staffChannelsVisibleToEveryone: boolean | null;
  readonly dangerousFakePermissionWidelyHeld: boolean | null;
  readonly oldUnlimitedInviteCount: number | null;
}

export interface AuditFinding {
  readonly id: string;
  readonly contributor: string;
  readonly group: string;
  readonly title: string;
  readonly severity: AuditSeverity;
  readonly status: AuditStatus;
  readonly recommendation: string;
  readonly fixable: boolean;
  readonly deduction: number;
  readonly ignored: boolean;
}

export interface AuditResult {
  readonly score: number;
  readonly summary: string;
  readonly findings: readonly AuditFinding[];
  readonly ignored: readonly AuditFinding[];
  readonly ranAt: number;
  readonly disclaimer: "guidance_only";
}

export interface AuditCheck {
  readonly id: string;
  readonly contributor: string;
  readonly group: string;
  readonly title: string;
  readonly severity: AuditSeverity;
  readonly recommendation: string;
  readonly fixable?: boolean;
  readonly evaluate: (evidence: AuditEvidence) => AuditStatus;
}

const deductions: Readonly<Record<AuditSeverity, number>> = {
  critical: 25,
  high: 15,
  medium: 8,
  low: 3,
};

const severityOrder: Readonly<Record<AuditSeverity, number>> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export class SecurityAuditRegistry {
  readonly #checks = new Map<string, AuditCheck>();

  register(check: AuditCheck): this {
    if (!check.id || this.#checks.has(check.id)) {
      throw new Error(`Audit check "${check.id}" is missing or already registered.`);
    }
    this.#checks.set(check.id, check);
    return this;
  }

  registerMany(checks: readonly AuditCheck[]): this {
    for (const check of checks) this.register(check);
    return this;
  }

  checks(): readonly AuditCheck[] {
    return [...this.#checks.values()];
  }

  audit(evidence: AuditEvidence, ignoredCheckIds: ReadonlySet<string> = new Set()): AuditResult {
    for (const ignored of ignoredCheckIds) {
      if (!this.#checks.has(ignored)) {
        throw new Error(`Ignored audit check "${ignored}" is not registered.`);
      }
    }
    const findings = [...this.#checks.values()]
      .map<AuditFinding>((check) => {
        const status = check.evaluate(evidence);
        return {
          id: check.id,
          contributor: check.contributor,
          group: check.group,
          title: check.title,
          severity: check.severity,
          status,
          recommendation: check.recommendation,
          fixable: check.fixable ?? false,
          deduction:
            status === "fail" && !ignoredCheckIds.has(check.id) ? deductions[check.severity] : 0,
          ignored: ignoredCheckIds.has(check.id),
        };
      })
      .sort((left, right) => severityOrder[right.severity] - severityOrder[left.severity]);
    const active = findings.filter((finding) => !finding.ignored);
    const ignored = findings.filter((finding) => finding.ignored);
    const deduction = active.reduce((total, finding) => total + finding.deduction, 0);
    const score = Math.max(0, 100 - deduction);
    return {
      score,
      summary:
        score >= 90
          ? "strong"
          : score >= 70
            ? "needs_attention"
            : score >= 40
              ? "weak"
              : "critical",
      findings: active,
      ignored,
      ranAt: evidence.now,
      disclaimer: "guidance_only",
    };
  }
}

export const defaultSecurityAuditChecks: readonly AuditCheck[] = [
  check(
    "discord.moderator_2fa",
    "discord",
    "Discord settings",
    "Moderator two-factor authentication is enabled",
    "high",
    "Require two-factor authentication for privileged moderation actions.",
    (e) => nullablePass(e.moderator2faEnabled === null ? null : e.moderator2faEnabled),
    true,
  ),
  check(
    "discord.verification_level",
    "discord",
    "Discord settings",
    "Verification level is medium or higher",
    "medium",
    "Raise the server verification level.",
    (e) => nullablePass(e.verificationLevel === null ? null : e.verificationLevel >= 2),
    true,
  ),
  check(
    "discord.explicit_content_filter",
    "discord",
    "Discord settings",
    "Explicit content filtering is enabled",
    "medium",
    "Enable the appropriate explicit-content filter.",
    (e) => nullablePass(e.explicitContentFilter === null ? null : e.explicitContentFilter > 0),
    true,
  ),
  check(
    "discord.default_notifications",
    "discord",
    "Discord settings",
    "Large servers do not notify all members by default",
    "low",
    "Change the default notification setting to mentions only.",
    (e) =>
      e.memberCount < 250
        ? "not_applicable"
        : nullablePass(
            e.defaultNotifications === null ? null : e.defaultNotifications === "mentions",
          ),
    true,
  ),
  check(
    "roles.everyone_dangerous",
    "discord",
    "Roles",
    "@everyone has no dangerous permission",
    "critical",
    "Remove dangerous permissions from @everyone.",
    (e) =>
      nullablePass(
        e.everyoneHasDangerousPermission === null ? null : !e.everyoneHasDangerousPermission,
      ),
    true,
  ),
  check(
    "roles.admin_members",
    "discord",
    "Roles",
    "Administrator is held by a small trusted group",
    "high",
    "Reduce the number of Administrator holders and review each role.",
    (e) =>
      nullablePass(e.administratorMemberCount === null ? null : e.administratorMemberCount <= 5),
  ),
  check(
    "roles.admin_bots",
    "discord",
    "Roles",
    "Administrator bots are whitelisted",
    "medium",
    "Whitelist trusted bots or remove Administrator from them.",
    (e) =>
      e.administratorBots.length === 0
        ? "not_applicable"
        : e.administratorBots.every((bot) => bot.whitelisted)
          ? "pass"
          : "fail",
  ),
  check(
    "roles.self_assign_escalation",
    "roles",
    "Roles",
    "Self-assignable roles cannot confer dangerous roles",
    "critical",
    "Keep self-assignable and dangerous role paths separate.",
    (e) =>
      nullablePass(
        e.dangerousRoleBelowSelfAssignable === null ? null : !e.dangerousRoleBelowSelfAssignable,
      ),
  ),
  check(
    "roles.mention_everyone",
    "discord",
    "Roles",
    "Mention Everyone is not granted broadly",
    "medium",
    "Restrict Mention Everyone to trusted roles.",
    (e) =>
      nullablePass(
        e.mentionEveryoneGrantedBroadly === null ? null : !e.mentionEveryoneGrantedBroadly,
      ),
  ),
  check(
    "bot.position",
    "discord",
    "Bot position",
    "The bot role is above protected roles",
    "high",
    "Move the bot role above roles it needs to moderate.",
    (e) =>
      nullablePass(
        e.botRolePosition === null || e.highestRoleToProtect === null
          ? null
          : e.botRolePosition > e.highestRoleToProtect,
      ),
  ),
  check(
    "bot.required_permissions",
    "discord",
    "Bot position",
    "Enabled modules have their required bot permissions",
    "high",
    "Grant only the missing permissions required by enabled modules.",
    (e) => (e.missingBotPermissions.length === 0 ? "pass" : "could_not_check"),
  ),
  check(
    "protection.antinuke",
    "antinuke",
    "Protection",
    "Antinuke and its key modules are enabled",
    "high",
    "Enable antinuke using a reviewed preset and whitelist trusted protection bots.",
    (e) => (e.antinukeEnabled && e.antinukeKeyModulesEnabled ? "pass" : "fail"),
    true,
  ),
  check(
    "protection.antiraid",
    "antiraid",
    "Protection",
    "Antiraid is enabled",
    "medium",
    "Enable antiraid checks suitable for the server.",
    (e) => (e.antiraidEnabled ? "pass" : "fail"),
    true,
  ),
  check(
    "protection.trusted_admins",
    "antinuke",
    "Protection",
    "There is an antinuke admin besides the owner",
    "low",
    "Designate at least one trusted antinuke admin.",
    (e) => (e.trustedAdminCount > 0 ? "pass" : "fail"),
  ),
  check(
    "protection.stale_whitelist",
    "antinuke",
    "Protection",
    "Protection whitelists reference current subjects",
    "low",
    "Remove stale protection whitelist entries.",
    (e) => (e.staleWhitelistCount === 0 ? "pass" : "fail"),
    true,
  ),
  check(
    "protection.backup",
    "backups",
    "Protection",
    "A recent backup exists",
    "medium",
    "Create or schedule a server backup.",
    (e) =>
      e.lastBackupAt === null || e.now - e.lastBackupAt > 7 * 24 * 60 * 60 * 1_000
        ? "fail"
        : "pass",
    true,
  ),
  check(
    "logging.private",
    "logging",
    "Protection",
    "A private log channel is configured",
    "medium",
    "Choose a staff-only log channel.",
    (e) =>
      !e.logChannelConfigured
        ? "fail"
        : nullablePass(
            e.logChannelVisibleToEveryone === null ? null : !e.logChannelVisibleToEveryone,
          ),
  ),
  check(
    "channels.webhook_firewall",
    "antinuke",
    "Channels",
    "Public webhooks are covered by the firewall",
    "low",
    "Enable webhook filtering or remove unneeded public webhooks.",
    (e) =>
      e.publicWebhooks === 0
        ? "not_applicable"
        : e.publicWebhooks === null
          ? "could_not_check"
          : e.webhookFirewallEnabled
            ? "pass"
            : "fail",
    true,
  ),
  check(
    "channels.staff_private",
    "discord",
    "Channels",
    "Staff channels are private",
    "high",
    "Remove @everyone view access from staff channels.",
    (e) =>
      nullablePass(
        e.staffChannelsVisibleToEveryone === null ? null : !e.staffChannelsVisibleToEveryone,
      ),
  ),
  check(
    "fake_permissions.dangerous",
    "fake_permissions",
    "Permissions",
    "Dangerous fake permissions are narrowly held",
    "high",
    "Restrict dangerous fake permissions to staff roles.",
    (e) =>
      nullablePass(
        e.dangerousFakePermissionWidelyHeld === null ? null : !e.dangerousFakePermissionWidelyHeld,
      ),
  ),
  check(
    "invites.old_unlimited",
    "discord",
    "Invites",
    "No old unlimited-use invites remain",
    "low",
    "Remove or replace old permanent unlimited-use invites.",
    (e) =>
      nullablePass(e.oldUnlimitedInviteCount === null ? null : e.oldUnlimitedInviteCount === 0),
  ),
];

export function createDefaultSecurityAuditRegistry(): SecurityAuditRegistry {
  return new SecurityAuditRegistry().registerMany(defaultSecurityAuditChecks);
}

export function viewSecurityAudit(
  result: AuditResult,
  viewerHasManageServer: boolean,
): AuditResult {
  if (!viewerHasManageServer) {
    throw new Error("Security audit results are restricted to staff.");
  }
  return structuredClone(result);
}

function check(
  id: string,
  contributor: string,
  group: string,
  title: string,
  severity: AuditSeverity,
  recommendation: string,
  evaluate: (evidence: AuditEvidence) => AuditStatus,
  fixable = false,
): AuditCheck {
  return { id, contributor, group, title, severity, recommendation, evaluate, fixable };
}

function nullablePass(value: boolean | null): AuditStatus {
  return value === null ? "could_not_check" : value ? "pass" : "fail";
}
