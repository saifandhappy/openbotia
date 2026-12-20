import { describe, expect, it } from "vitest";

import {
  acceptAuditFix,
  createDefaultSecurityAuditRegistry,
  planAuditFix,
  viewSecurityAudit,
} from "../src/index.js";
import type { AuditEvidence } from "../src/index.js";

const evidence: AuditEvidence = {
  guildId: "guild",
  memberCount: 500,
  moderator2faEnabled: false,
  verificationLevel: 1,
  explicitContentFilter: 0,
  defaultNotifications: "all",
  everyoneHasDangerousPermission: true,
  administratorMemberCount: 20,
  administratorBots: [{ id: "bot", whitelisted: false }],
  dangerousRoleBelowSelfAssignable: true,
  mentionEveryoneGrantedBroadly: true,
  botRolePosition: 1,
  highestRoleToProtect: 10,
  missingBotPermissions: ["ViewAuditLog"],
  antinukeEnabled: false,
  antinukeKeyModulesEnabled: false,
  antiraidEnabled: false,
  trustedAdminCount: 0,
  staleWhitelistCount: 2,
  lastBackupAt: null,
  now: 1_000_000,
  logChannelConfigured: false,
  logChannelVisibleToEveryone: true,
  publicWebhooks: 2,
  webhookFirewallEnabled: false,
  staffChannelsVisibleToEveryone: true,
  dangerousFakePermissionWidelyHeld: true,
  oldUnlimitedInviteCount: 3,
};

describe("security audit", () => {
  it("scores a weak guild with critical findings first", () => {
    const result = createDefaultSecurityAuditRegistry().audit(evidence);
    expect(result.score).toBe(0);
    expect(result.findings[0]?.severity).toBe("critical");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "roles.everyone_dangerous", status: "fail" }),
        expect.objectContaining({ id: "bot.required_permissions", status: "could_not_check" }),
      ]),
    );
  });

  it("raises the score when failures are fixed or explicitly ignored", () => {
    const registry = createDefaultSecurityAuditRegistry();
    const mostlySafe: AuditEvidence = {
      ...evidence,
      moderator2faEnabled: true,
      verificationLevel: 4,
      explicitContentFilter: 2,
      defaultNotifications: "mentions",
      everyoneHasDangerousPermission: false,
      administratorMemberCount: 3,
      administratorBots: [],
      dangerousRoleBelowSelfAssignable: false,
      mentionEveryoneGrantedBroadly: false,
      botRolePosition: 20,
      missingBotPermissions: [],
      antinukeEnabled: true,
      antinukeKeyModulesEnabled: true,
      antiraidEnabled: true,
      trustedAdminCount: 2,
      staleWhitelistCount: 0,
      lastBackupAt: 900_000,
      logChannelConfigured: true,
      logChannelVisibleToEveryone: false,
      publicWebhooks: 0,
      staffChannelsVisibleToEveryone: false,
      dangerousFakePermissionWidelyHeld: false,
      oldUnlimitedInviteCount: 0,
    };
    const weak = registry.audit({ ...mostlySafe, everyoneHasDangerousPermission: true });
    const fixed = registry.audit(mostlySafe);
    expect(fixed.score).toBeGreaterThan(weak.score);
    const ignored = registry.audit(
      { ...mostlySafe, everyoneHasDangerousPermission: true },
      new Set(["roles.everyone_dangerous"]),
    );
    expect(ignored.ignored).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "roles.everyone_dangerous" })]),
    );
    expect(() => registry.audit(evidence, new Set(["does.not.exist"]))).toThrow(/not registered/);
  });

  it("does not expose a server audit to a non-staff viewer", () => {
    const result = createDefaultSecurityAuditRegistry().audit(evidence);
    expect(() => viewSecurityAudit(result, false)).toThrow(/restricted to staff/);
  });

  it("gates reversible Discord fixes and refuses fixes that are not supported", () => {
    const result = createDefaultSecurityAuditRegistry().audit(evidence);
    const critical = result.findings.find((finding) => finding.id === "roles.everyone_dangerous");
    expect(critical).toBeDefined();
    const plan = planAuditFix(critical!);
    expect(plan.changesDiscordState).toBe(true);
    expect(plan.guard.reversible).toBe(true);
    expect(() => acceptAuditFix(plan, "wrong")).toThrow(/exact plan confirmation/);

    const manual = result.findings.find((finding) => finding.id === "roles.admin_members");
    expect(() => planAuditFix(manual!)).toThrow(/manual fix/);
  });
});
