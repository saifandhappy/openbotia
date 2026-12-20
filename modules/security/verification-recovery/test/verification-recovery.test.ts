import { describe, expect, it } from "vitest";

import {
  RecoveryStateMachine,
  VerificationStateMachine,
  assessVerificationRisk,
  buildRecoveryPreview,
} from "../src/index.js";
import type {
  RecoveryJournalEvent,
  VerificationChallengeProvider,
  VerificationConfiguration,
  VerificationRiskInput,
} from "../src/index.js";

const member: VerificationRiskInput = {
  memberId: "member",
  accountAgeDays: 1,
  hasDefaultAvatar: true,
  spammerFlag: false,
  inviteRisk: true,
  usernamePatternMatch: false,
  memberRoleIds: [],
};

const configuration: VerificationConfiguration = {
  mode: "review",
  risk: { riskyAccountAgeDays: 7, gateByRisk: true, threshold: 50 },
  bypassMemberIds: new Set(),
  bypassRoleIds: new Set(),
  challengeAttempts: 3,
  timeoutAction: "kick",
};

describe("verification", () => {
  it("scores risk transparently and bypasses a low-risk member", () => {
    expect(assessVerificationRisk(member, configuration.risk)).toMatchObject({
      score: 75,
      risky: true,
    });
    const machine = new VerificationStateMachine(
      { ...member, accountAgeDays: 30, hasDefaultAvatar: false, inviteRisk: false },
      configuration,
    );
    expect(machine.planStart()).toBeUndefined();
    expect(machine.state.phase).toBe("bypassed");
    expect(
      assessVerificationRisk(
        {
          ...member,
          spammerFlag: true,
          usernamePatternMatch: true,
        },
        configuration.risk,
      ).score,
    ).toBe(100);
  });

  it("requires a reviewed decision and exact confirmation", () => {
    const machine = new VerificationStateMachine(member, configuration);
    const hold = machine.planStart();
    expect(hold).toBeDefined();
    machine.confirmStart(hold!.id, hold!.guard.confirmation);
    const plan = machine.approve("reviewer");
    expect(plan.kind).toBe("grant_verified_role");
    expect(() => machine.confirmDecision(plan.id, "wrong")).toThrow(/exact confirmation/);
    machine.confirmDecision(plan.id, plan.guard.confirmation);
    expect(machine.state.phase).toBe("verified");
  });

  it("moves repeated captcha failures to staff review and supports accessible challenges", async () => {
    const captcha = new VerificationStateMachine(member, { ...configuration, mode: "captcha" });
    const hold = captcha.planStart();
    captcha.confirmStart(hold!.id, hold!.guard.confirmation);
    const provider: VerificationChallengeProvider = {
      async create({ memberId, alternative, now }) {
        return {
          id: `${memberId}-${now}`,
          memberId,
          kind: alternative ? "accessible" : "image",
          publicPrompt: "answer",
          expiresAt: now + 60_000,
        };
      },
      async verify(challenge, answer, now) {
        return { valid: answer === "correct" && now < challenge.expiresAt, reason: "incorrect" };
      },
    };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await captcha.beginChallenge(provider, attempt * 1_000, attempt === 0);
      await captcha.answerChallenge(provider, "wrong", attempt * 1_000 + 1);
    }
    expect(captcha.state).toMatchObject({ phase: "held", mode: "review", attempts: 3 });
  });

  it("rejects an attacker-supplied challenge provider result for another member", async () => {
    const machine = new VerificationStateMachine(member, { ...configuration, mode: "captcha" });
    const hold = machine.planStart();
    machine.confirmStart(hold!.id, hold!.guard.confirmation);
    await expect(
      machine.beginChallenge(
        {
          async create() {
            return {
              id: "x",
              memberId: "other",
              kind: "image",
              publicPrompt: "x",
              expiresAt: 20_000,
            };
          },
          async verify() {
            return { valid: false, reason: "incorrect" };
          },
        },
        1_000,
      ),
    ).rejects.toThrow(/invalid challenge/);
  });
});

describe("recovery plans", () => {
  const events: readonly RecoveryJournalEvent[] = [
    {
      id: "ban-1",
      kind: "ban",
      actorId: "actor",
      subjectId: "banned",
      occurredAt: 2_000,
      before: null,
    },
    {
      id: "kick-1",
      kind: "kick",
      actorId: "actor",
      subjectId: "kicked",
      occurredAt: 2_100,
      before: null,
    },
    {
      id: "role-1",
      kind: "role_removed",
      actorId: "actor",
      subjectId: "member",
      occurredAt: 2_200,
      before: { roleIds: ["admin"] },
    },
  ];

  it("previews only reversible events and explicitly reports irrecoverable kicks", () => {
    const preview = buildRecoveryPreview(events, {
      actorId: "actor",
      from: 1_000,
      until: 3_000,
    });
    expect(preview.selected.map((action) => action.kind)).toEqual([
      "unban_member",
      "restore_member_role",
    ]);
    expect(preview.unavailable).toEqual([
      { eventId: "kick-1", reason: "kicked_members_cannot_be_restored" },
    ]);
  });

  it("is confirmation gated and resumable", () => {
    const preview = buildRecoveryPreview(events, { from: 1_000, until: 3_000 });
    const machine = new RecoveryStateMachine();
    machine.preview(preview);
    const confirmations = Object.fromEntries(
      preview.selected.map((action) => [action.id, action.guard.confirmation]),
    );
    machine.confirm(confirmations);
    machine.markActionCompleted(preview.selected[0]!.id);
    machine.pause();
    machine.resume();
    machine.markActionCompleted(preview.selected[1]!.id);
    machine.complete();
    expect(machine.state.phase).toBe("completed");
  });

  it("will not act on an expired or cross-scope journal event", () => {
    const preview = buildRecoveryPreview(events, {
      actorId: "other",
      from: 5_000,
      until: 6_000,
    });
    expect(preview.selected).toEqual([]);
    expect(preview.unavailable).toEqual([]);
  });
});
