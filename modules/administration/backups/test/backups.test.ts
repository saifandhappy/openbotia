import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  RestoreStateMachine,
  buildRestorePlan,
  confirmBackupDeletion,
  hasDangerousPermissions,
  planBackupRotation,
  parseBackupSnapshot,
  sealSnapshot,
  validateBackupSnapshot,
} from "../src/index.js";
import type { BackupSnapshot, SnapshotContent } from "../src/index.js";

function content(): SnapshotContent {
  return {
    guild: {
      id: "guild",
      name: "Test",
      iconReference: null,
      bannerReference: null,
      verificationLevel: 2,
      defaultNotifications: "mentions",
      systemChannelId: null,
      rulesChannelId: null,
    },
    roles: [
      {
        id: "role",
        name: "Staff",
        color: 0,
        permissions: "8",
        position: 3,
        hoist: true,
        mentionable: false,
        iconReference: null,
      },
    ],
    channels: [
      {
        id: "channel",
        name: "staff",
        type: "text",
        categoryId: null,
        position: 1,
        topic: null,
        slowmodeSeconds: 0,
        ageRestricted: false,
        bitrate: null,
        userLimit: null,
        overwrites: [{ targetId: "role", targetType: "role", allow: "1024", deny: "0" }],
      },
    ],
    emojis: [],
    botSettings: { "module.enabled": true },
    memberRoles: [{ memberId: "member", roleIds: ["role"] }],
    bans: [],
  };
}

function snapshot(): BackupSnapshot {
  return sealSnapshot({
    id: "backup",
    guildId: "guild",
    createdAt: "2026-01-01T00:00:00.000Z",
    content: content(),
  });
}

describe("backup validation", () => {
  it("round-trips a sealed snapshot and rejects tampering", () => {
    const sealed = snapshot();
    expect(parseBackupSnapshot(JSON.stringify(sealed))).toEqual(sealed);
    const tampered = {
      ...sealed,
      content: {
        ...sealed.content,
        guild: { ...sealed.content.guild, name: "Tampered" },
      },
    };
    expect(validateBackupSnapshot(tampered).valid).toBe(false);
  });

  it("rejects secret-bearing settings, duplicate ids, and oversized imports", () => {
    const unsafe = snapshot();
    const poisoned = {
      ...unsafe,
      content: {
        ...unsafe.content,
        botSettings: { discord_token: "secret" },
        roles: [...unsafe.content.roles, { ...unsafe.content.roles[0]! }],
      },
    };
    const checksum = createHash("sha256")
      .update(JSON.stringify(poisoned.content, Object.keys(poisoned.content).sort()))
      .digest("hex");
    expect(validateBackupSnapshot({ ...poisoned, checksum }).errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/not safe/),
        expect.stringMatching(/duplicate id/),
      ]),
    );
    expect(() => parseBackupSnapshot("x".repeat(10 * 1024 * 1024 + 1))).toThrow(/limit/);
  });

  it("never rotates locked snapshots and gates deletion reversibly", () => {
    const plans = planBackupRotation(
      [
        { id: "new", automatic: true, locked: false, createdAt: 3, archiveReference: "new" },
        { id: "locked-old", automatic: true, locked: true, createdAt: 2, archiveReference: "old" },
        { id: "old", automatic: true, locked: false, createdAt: 1, archiveReference: "older" },
      ],
      1,
    );
    expect(plans.map((plan) => plan.backupId)).toEqual(["old"]);
    expect(plans[0]?.guard.reversible).toBe(true);
    expect(() => confirmBackupDeletion(plans[0]!, "wrong")).toThrow(/exact confirmation/);
  });
});

describe("restore planning", () => {
  it("makes no direct change and refuses unconfirmed application", () => {
    const saved = snapshot();
    const damaged: SnapshotContent = {
      ...saved.content,
      roles: [],
      channels: [],
      botSettings: {},
    };
    const plan = buildRestorePlan(saved, damaged, {
      roles: true,
      channels: true,
      settings: true,
      members: false,
      bans: false,
      removeMissing: false,
    });
    expect(plan.actions.map((action) => action.kind)).toEqual([
      "create_role",
      "create_channel",
      "update_settings",
    ]);
    expect(plan.actions[0]?.dangerousPermissions).toBe(true);
    expect(hasDangerousPermissions("8")).toBe(true);

    const machine = new RestoreStateMachine();
    machine.plan(plan);
    expect(machine.nextAction()).toBeUndefined();
    expect(() => machine.confirm(plan.id, plan.planHash, "wrong")).toThrow(/exact plan id/);
    machine.confirm(plan.id, plan.planHash, plan.guard.confirmation);
    const next = machine.nextAction();
    expect(next?.id).toBe(plan.actions[0]?.id);
  });

  it("resumes after interruption and reverses with a separate confirmation", () => {
    const plan = buildRestorePlan(snapshot(), content(), {
      roles: true,
      channels: true,
      settings: true,
      members: true,
      bans: true,
      removeMissing: true,
    });
    const machine = new RestoreStateMachine();
    machine.plan(plan);
    machine.confirm(plan.id, plan.planHash, plan.guard.confirmation);
    for (const action of plan.actions.slice(0, 2)) machine.markCompleted(action.id);
    machine.pause();
    machine.resume();
    for (const action of plan.actions.slice(2)) machine.markCompleted(action.id);
    machine.finish();
    expect(() => machine.rollback(plan.id, "wrong")).toThrow(/exact confirmation/);
    machine.rollback(plan.id, `confirm-rollback:${plan.id}`);
    expect(machine.state.phase).toBe("rolled_back");
  });

  it("requires role restoration when channel overwrites refer to roles", () => {
    expect(() =>
      buildRestorePlan(
        snapshot(),
        { ...content(), channels: [] },
        {
          roles: false,
          channels: true,
          settings: false,
          members: false,
          bans: false,
          removeMissing: false,
        },
      ),
    ).toThrow(/requires roles/);
  });
});
