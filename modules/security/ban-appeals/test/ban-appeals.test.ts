import { describe, expect, it } from "vitest";

import {
  AppealReviewStateMachine,
  AppealSubmissionLimiter,
  evaluateAppealEligibility,
  validateAppealAnswers,
} from "../src/index.js";
import type { AppealBan, AppealPolicy } from "../src/index.js";

const ban: AppealBan = {
  id: "ban",
  memberId: "member",
  bannedAt: 1_000,
  isStillBanned: true,
  hardBan: false,
};

const policy: AppealPolicy = {
  enabled: true,
  waitAfterBanMs: 1_000,
  cooldownAfterRejectionMs: 10_000,
  maximumPerBan: 3,
  allowHardBans: false,
};

describe("appeal eligibility", () => {
  it("confines an appeal to the authenticated banned account", () => {
    expect(
      evaluateAppealEligibility(
        {
          authenticatedMemberId: "attacker",
          requestedMemberId: "victim",
          ban,
          now: 3_000,
          blockedMemberIds: new Set(),
          history: [],
        },
        policy,
      ),
    ).toEqual({ allowed: false, reason: "identity_mismatch" });
  });

  it("enforces wait, maximum, cooldown, and hard-ban safeguards", () => {
    expect(
      evaluateAppealEligibility(
        {
          authenticatedMemberId: "member",
          requestedMemberId: "member",
          ban,
          now: 1_500,
          blockedMemberIds: new Set(),
          history: [],
        },
        policy,
      ),
    ).toEqual({ allowed: false, reason: "too_soon", retryAt: 2_000 });
    expect(
      evaluateAppealEligibility(
        {
          authenticatedMemberId: "member",
          requestedMemberId: "member",
          ban,
          now: 3_000,
          blockedMemberIds: new Set(),
          history: [
            { id: "old", banId: "ban", status: "rejected", submittedAt: 2_000, decidedAt: 2_500 },
          ],
        },
        policy,
      ),
    ).toEqual({ allowed: false, reason: "cooldown", retryAt: 12_500 });
    expect(
      evaluateAppealEligibility(
        {
          authenticatedMemberId: "member",
          requestedMemberId: "member",
          ban: { ...ban, hardBan: true },
          now: 3_000,
          blockedMemberIds: new Set(),
          history: [],
        },
        policy,
      ),
    ).toEqual({ allowed: false, reason: "hard_ban" });
  });

  it("bounds hostile form submissions and rate limits abuse", () => {
    expect(() =>
      validateAppealAnswers(
        [{ id: "why", text: "Why?", required: true, long: false }],
        [{ questionId: "why", value: "x".repeat(1_001) }],
      ),
    ).toThrow(/unsafe or too long/);
    const limiter = new AppealSubmissionLimiter(60_000, 2, 3);
    expect(limiter.check("member", "ip", 1_000)).toBe("allowed");
    expect(limiter.check("member", "other", 2_000)).toBe("allowed");
    expect(limiter.check("member", "other", 3_000)).toBe("limited");
  });
});

describe("appeal review", () => {
  it("requires independent votes, owner approval for hard bans, and exact unban confirmation", () => {
    const machine = new AppealReviewStateMachine(
      {
        id: "appeal",
        banId: "ban",
        memberId: "member",
        hardBan: true,
        honeypotIncidentId: "incident",
        antiraidEventId: null,
      },
      2,
    );
    machine.approve("reviewer", true);
    machine.approve("second", false);
    expect(machine.state).toMatchObject({ ownerApproved: true });
    const action = machine.planAccept("reviewer", true, "Welcome back.");
    expect(action.kind).toBe("accept_unban");
    expect(action.guard.rollback).toBe("reban_from_case");
    expect(() => machine.confirmDecision(action.id, "wrong")).toThrow(/exact confirmation/);
    machine.confirmDecision(action.id, action.guard.confirmation);
    expect(machine.state.phase).toBe("accepted");
  });

  it("keeps replies and text erasure in explicit reversible states", () => {
    const machine = new AppealReviewStateMachine(
      {
        id: "appeal",
        banId: "ban",
        memberId: "member",
        hardBan: false,
        honeypotIncidentId: null,
        antiraidEventId: null,
      },
      1,
    );
    machine.requestReply("staff", "Can you add context?");
    machine.receiveReply("<script>alert(1)</script> is plain text");
    const reject = machine.planReject("staff", "Not yet.");
    machine.confirmDecision(reject.id, reject.guard.confirmation);
    const erase = machine.planEraseText("staff");
    machine.confirmDecision(erase.id, erase.guard.confirmation);
    expect(machine.state.phase).toBe("text_erased");
    expect(erase.guard.rollback).toBe("restore_text_archive");
  });
});
