import { describe, expect, it } from "vitest";

import {
  RaidStateMachine,
  acceptMemberAction,
  evaluateMemberJoin,
  matchesPattern,
  planRaidMemberAction,
  validateUsernamePattern,
} from "../src/index.js";
import type {
  AntiraidMember,
  AntiraidMemberPolicy,
  MassJoinConfiguration,
  SafetySnapshot,
} from "../src/index.js";

const member: AntiraidMember = {
  id: "member",
  joinedAt: 20 * 86_400_000,
  accountCreatedAt: 19 * 86_400_000,
  hasDefaultAvatar: true,
  isBot: false,
  displayName: "normal user",
  isOwner: false,
};

const memberPolicy: AntiraidMemberPolicy = {
  whitelist: new Set(),
  minimumAccountAgeDays: 7,
  accountAgeEnabled: true,
  defaultAvatarEnabled: false,
  botProtectionEnabled: false,
  action: "kick",
  usernamePatterns: [],
};

const massJoin: MassJoinConfiguration = {
  threshold: 2,
  windowMs: 60_000,
  quietPeriodMs: 600_000,
  punish: true,
  action: "kick",
  lockChannels: true,
  shutters: true,
  raiseVerification: true,
};

const snapshot: SafetySnapshot = {
  id: "safety",
  persisted: true,
  verificationLevel: 1,
  lockedChannelIds: [],
  invitesPaused: false,
  directMessagesPaused: false,
};

describe("antiraid member policy", () => {
  it("applies checks in order and gates punishment", () => {
    const decision = evaluateMemberJoin(member, memberPolicy);
    expect(decision.kind).toBe("action");
    if (decision.kind !== "action") throw new Error("expected action");
    expect(decision.plan.reason).toBe("account_age");
    expect(decision.plan.guard.rollback).toBe("invite_restore");
    expect(() => acceptMemberAction(decision.plan, "nope")).toThrow(/exact confirmation/);
  });

  it("never actions the owner or a whitelist entry", () => {
    expect(evaluateMemberJoin({ ...member, isOwner: true }, memberPolicy)).toEqual({
      kind: "allow",
      reason: "whitelisted",
    });
    expect(evaluateMemberJoin(member, { ...memberPolicy, whitelist: new Set(["member"]) })).toEqual(
      { kind: "allow", reason: "whitelisted" },
    );
  });

  it("bounds and validates hostile regular expressions", () => {
    expect(validateUsernamePattern({ id: "bad", value: "(a+)+$", regex: true })).not.toEqual([]);
    expect(validateUsernamePattern({ id: "ref", value: "(a)\\1", regex: true })).not.toEqual([]);
    expect(() =>
      matchesPattern({ id: "large", value: "a", regex: false }, "x".repeat(513)),
    ).toThrow(/bounded matching input/);
  });
});

describe("raid state machine", () => {
  it("enters only at the threshold and restores after confirmation", () => {
    const machine = new RaidStateMachine(massJoin);
    expect(machine.recordJoin("one", 1_000, snapshot)).toBe("observing");
    const activation = machine.recordJoin("two", 2_000, snapshot);
    expect(activation).not.toBe("observing");
    if (activation === "observing") throw new Error("expected activation");
    expect(activation.joinedMemberIds).toEqual(["one", "two"]);
    machine.confirmActivation(activation.id, activation.guard.confirmation);
    expect(planRaidMemberAction(activation, "three", 3_000)).toMatchObject({
      reason: "raid",
      guard: { confirmationRequired: true, reversible: true },
    });
    const end = machine.planEnd(3_000, "not_a_raid");
    machine.confirmEnd(end.id, end.guard.confirmation);
    machine.completeEnd(end.id);
    expect(machine.state.phase).toBe("idle");
  });

  it("automatically plans an end only after the quiet period", () => {
    const machine = new RaidStateMachine(massJoin);
    machine.recordJoin("one", 1_000, snapshot);
    const activation = machine.recordJoin("two", 2_000, snapshot);
    if (activation === "observing") throw new Error("expected activation");
    machine.confirmActivation(activation.id, activation.guard.confirmation);
    expect(machine.planAutomaticEnd(601_999)).toBeUndefined();
    expect(machine.planAutomaticEnd(602_000)?.reason).toBe("quiet");
  });

  it("does not count a redelivered join event twice", () => {
    const machine = new RaidStateMachine(massJoin);
    machine.recordJoin("one", 1_000, snapshot);
    expect(machine.recordJoin("one", 1_000, snapshot)).toBe("observing");
    expect(machine.recordJoin("two", 2_000, snapshot)).not.toBe("observing");
  });

  it("requires snapshots to be persisted", () => {
    const machine = new RaidStateMachine(massJoin);
    machine.recordJoin("one", 1_000, snapshot);
    expect(() =>
      machine.recordJoin("two", 2_000, {
        ...snapshot,
        persisted: false,
      } as unknown as SafetySnapshot),
    ).toThrow(/persisted/);
  });
});
