export type VerificationMode = "off" | "button" | "captcha" | "review";

export interface VerificationRiskInput {
  readonly memberId: string;
  readonly accountAgeDays: number;
  readonly hasDefaultAvatar: boolean;
  readonly spammerFlag: boolean;
  readonly inviteRisk: boolean;
  readonly usernamePatternMatch: boolean;
  readonly memberRoleIds: readonly string[];
}

export interface VerificationRiskPolicy {
  readonly riskyAccountAgeDays: number;
  readonly gateByRisk: boolean;
  readonly threshold: number;
}

export interface VerificationConfiguration {
  readonly mode: VerificationMode;
  readonly risk: VerificationRiskPolicy;
  readonly bypassMemberIds: ReadonlySet<string>;
  readonly bypassRoleIds: ReadonlySet<string>;
  readonly challengeAttempts: number;
  readonly timeoutAction: "none" | "kick";
}

export interface VerificationRiskAssessment {
  readonly score: number;
  readonly risky: boolean;
  readonly factors: readonly string[];
}

export interface VerificationChallenge {
  readonly id: string;
  readonly memberId: string;
  readonly kind: "image" | "accessible";
  readonly publicPrompt: string;
  readonly expiresAt: number;
}

export interface VerificationChallengeResult {
  readonly valid: boolean;
  readonly reason: "correct" | "incorrect" | "expired";
}

export interface VerificationChallengeProvider {
  create(
    input: Readonly<{ memberId: string; alternative: boolean; now: number }>,
  ): Promise<VerificationChallenge>;
  verify(
    challenge: VerificationChallenge,
    answer: string,
    now: number,
  ): Promise<VerificationChallengeResult>;
}

export interface VerificationActionPlan {
  readonly id: string;
  readonly memberId: string;
  readonly kind:
    "assign_hold_role" | "grant_verified_role" | "remove_unverified_member" | "record_denial";
  readonly reason: "risk_hold" | "button" | "challenge" | "review" | "timeout" | "denial";
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "restore_member_roles" | "invite_restore" | "clear_denial";
  }>;
}

export type VerificationState =
  | Readonly<{ phase: "unstarted"; memberId: string }>
  | Readonly<{ phase: "bypassed"; memberId: string; reason: "off" | "bypass" | "low_risk" }>
  | Readonly<{ phase: "start_planned"; memberId: string; plan: VerificationActionPlan }>
  | Readonly<{
      phase: "held";
      memberId: string;
      mode: "button" | "captcha" | "review";
      attempts: number;
    }>
  | Readonly<{
      phase: "challenging";
      memberId: string;
      challenge: VerificationChallenge;
      attempts: number;
    }>
  | Readonly<{ phase: "decision_planned"; memberId: string; plan: VerificationActionPlan }>
  | Readonly<{ phase: "verified"; memberId: string; plan: VerificationActionPlan }>
  | Readonly<{ phase: "denied"; memberId: string; plan: VerificationActionPlan }>
  | Readonly<{ phase: "expired"; memberId: string; plan: VerificationActionPlan }>;

export function assessVerificationRisk(
  input: VerificationRiskInput,
  policy: VerificationRiskPolicy,
): VerificationRiskAssessment {
  if (
    !Number.isInteger(policy.riskyAccountAgeDays) ||
    policy.riskyAccountAgeDays < 1 ||
    policy.riskyAccountAgeDays > 365
  ) {
    throw new Error("risk account age must be an integer from 1 to 365.");
  }
  if (!Number.isInteger(policy.threshold) || policy.threshold < 1 || policy.threshold > 100) {
    throw new Error("risk threshold must be an integer from 1 to 100.");
  }
  const factors: string[] = [];
  let score = 0;
  if (!Number.isFinite(input.accountAgeDays) || input.accountAgeDays < 0) {
    throw new Error("Account age must be a non-negative number.");
  }
  if (input.accountAgeDays < policy.riskyAccountAgeDays) {
    factors.push("young_account");
    score += 35;
  }
  if (input.hasDefaultAvatar) {
    factors.push("default_avatar");
    score += 15;
  }
  if (input.spammerFlag) {
    factors.push("spammer_flag");
    score += 40;
  }
  if (input.inviteRisk) {
    factors.push("invite_risk");
    score += 25;
  }
  if (input.usernamePatternMatch) {
    factors.push("username_pattern");
    score += 15;
  }
  const boundedScore = Math.min(100, score);
  return { score: boundedScore, risky: boundedScore >= policy.threshold, factors };
}

export class VerificationStateMachine {
  #state: VerificationState;
  readonly #member: VerificationRiskInput;
  readonly #configuration: VerificationConfiguration;

  constructor(member: VerificationRiskInput, configuration: VerificationConfiguration) {
    validateVerificationConfiguration(configuration);
    this.#member = structuredClone(member);
    this.#configuration = structuredClone(configuration);
    this.#state = { phase: "unstarted", memberId: member.memberId };
  }

  get state(): VerificationState {
    return structuredClone(this.#state);
  }

  planStart(): VerificationActionPlan | undefined {
    if (this.#state.phase !== "unstarted") {
      throw new Error("Verification can only start once.");
    }
    if (this.#configuration.mode === "off") {
      this.#state = { phase: "bypassed", memberId: this.#member.memberId, reason: "off" };
      return undefined;
    }
    if (
      this.#configuration.bypassMemberIds.has(this.#member.memberId) ||
      this.#member.memberRoleIds.some((role) => this.#configuration.bypassRoleIds.has(role))
    ) {
      this.#state = { phase: "bypassed", memberId: this.#member.memberId, reason: "bypass" };
      return undefined;
    }
    const risk = assessVerificationRisk(this.#member, this.#configuration.risk);
    if (this.#configuration.risk.gateByRisk && !risk.risky) {
      this.#state = { phase: "bypassed", memberId: this.#member.memberId, reason: "low_risk" };
      return undefined;
    }
    const plan = actionPlan(
      this.#member.memberId,
      "assign_hold_role",
      "risk_hold",
      "restore_member_roles",
    );
    this.#state = { phase: "start_planned", memberId: this.#member.memberId, plan };
    return structuredClone(plan);
  }

  confirmStart(planId: string, confirmation: string): void {
    if (this.#state.phase !== "start_planned") {
      throw new Error(`Cannot confirm verification start from phase "${this.#state.phase}".`);
    }
    assertConfirmation(this.#state.plan, planId, confirmation);
    const mode = this.#configuration.mode;
    if (mode === "off") {
      throw new Error("Off mode cannot enter a held state.");
    }
    this.#state = { phase: "held", memberId: this.#member.memberId, mode, attempts: 0 };
  }

  async beginChallenge(
    provider: VerificationChallengeProvider,
    now: number,
    alternative = false,
  ): Promise<VerificationChallenge> {
    if (this.#state.phase !== "held" || this.#state.mode !== "captcha") {
      throw new Error("A captcha challenge can only begin for a held captcha verification.");
    }
    const challenge = await provider.create({
      memberId: this.#member.memberId,
      alternative,
      now,
    });
    if (
      !challenge.id ||
      challenge.memberId !== this.#member.memberId ||
      challenge.expiresAt <= now ||
      challenge.expiresAt - now > 60 * 60 * 1_000 ||
      (challenge.kind === "image" && alternative)
    ) {
      throw new Error("Challenge provider returned an invalid challenge.");
    }
    this.#state = {
      phase: "challenging",
      memberId: this.#member.memberId,
      challenge,
      attempts: this.#state.attempts,
    };
    return structuredClone(challenge);
  }

  async answerChallenge(
    provider: VerificationChallengeProvider,
    answer: string,
    now: number,
  ): Promise<VerificationActionPlan | undefined> {
    if (this.#state.phase !== "challenging") {
      throw new Error("No active verification challenge.");
    }
    if (answer.length === 0 || answer.length > 1_000) {
      throw new Error("Challenge answer must contain 1 to 1000 characters.");
    }
    const result = await provider.verify(this.#state.challenge, answer, now);
    const attempts = this.#state.attempts + 1;
    if (result.valid) {
      return this.planDecision("grant_verified_role", "challenge", "restore_member_roles");
    }
    if (result.reason === "expired" || attempts >= this.#configuration.challengeAttempts) {
      this.#state = { phase: "held", memberId: this.#member.memberId, mode: "review", attempts };
      return undefined;
    }
    this.#state = {
      phase: "held",
      memberId: this.#member.memberId,
      mode: "captcha",
      attempts,
    };
    return undefined;
  }

  completeButton(): VerificationActionPlan {
    if (this.#state.phase !== "held" || this.#state.mode !== "button") {
      throw new Error("Button verification is not active.");
    }
    return this.planDecision("grant_verified_role", "button", "restore_member_roles");
  }

  approve(reviewerId: string): VerificationActionPlan {
    assertReviewer(reviewerId);
    if (this.#state.phase !== "held" || this.#state.mode !== "review") {
      throw new Error("Review approval is only valid for a held review.");
    }
    return this.planDecision("grant_verified_role", "review", "restore_member_roles");
  }

  deny(reviewerId: string): VerificationActionPlan {
    assertReviewer(reviewerId);
    if (this.#state.phase !== "held" || this.#state.mode !== "review") {
      throw new Error("Review denial is only valid for a held review.");
    }
    return this.planDecision("record_denial", "denial", "clear_denial");
  }

  expire(now: number, deadline: number): VerificationActionPlan | undefined {
    if (now < deadline || this.#state.phase !== "held") {
      return undefined;
    }
    if (this.#configuration.timeoutAction === "none") {
      return undefined;
    }
    return this.planDecision("remove_unverified_member", "timeout", "invite_restore");
  }

  confirmDecision(planId: string, confirmation: string): void {
    if (this.#state.phase !== "decision_planned") {
      throw new Error(`Cannot confirm verification decision from phase "${this.#state.phase}".`);
    }
    assertConfirmation(this.#state.plan, planId, confirmation);
    const plan = this.#state.plan;
    if (plan.kind === "grant_verified_role") {
      this.#state = { phase: "verified", memberId: this.#member.memberId, plan };
    } else if (plan.kind === "record_denial") {
      this.#state = { phase: "denied", memberId: this.#member.memberId, plan };
    } else {
      this.#state = { phase: "expired", memberId: this.#member.memberId, plan };
    }
  }

  private planDecision(
    kind: VerificationActionPlan["kind"],
    reason: VerificationActionPlan["reason"],
    rollback: VerificationActionPlan["guard"]["rollback"],
  ): VerificationActionPlan {
    const plan = actionPlan(this.#member.memberId, kind, reason, rollback);
    this.#state = { phase: "decision_planned", memberId: this.#member.memberId, plan };
    return structuredClone(plan);
  }
}

function actionPlan(
  memberId: string,
  kind: VerificationActionPlan["kind"],
  reason: VerificationActionPlan["reason"],
  rollback: VerificationActionPlan["guard"]["rollback"],
): VerificationActionPlan {
  const id = `${memberId}:${kind}:${reason}`;
  return {
    id,
    memberId,
    kind,
    reason,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback,
    },
  };
}

function assertConfirmation(
  plan: VerificationActionPlan,
  planId: string,
  confirmation: string,
): void {
  if (plan.id !== planId || confirmation !== plan.guard.confirmation) {
    throw new Error("Verification action requires its exact confirmation token.");
  }
}

function assertReviewer(reviewerId: string): void {
  if (!reviewerId.trim()) {
    throw new Error("A verification reviewer id is required.");
  }
}

function validateVerificationConfiguration(configuration: VerificationConfiguration): void {
  if (
    !Number.isInteger(configuration.challengeAttempts) ||
    configuration.challengeAttempts < 1 ||
    configuration.challengeAttempts > 10
  ) {
    throw new Error("challengeAttempts must be an integer from 1 to 10.");
  }
}
