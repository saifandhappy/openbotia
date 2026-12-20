export interface AppealQuestion {
  readonly id: string;
  readonly text: string;
  readonly required: boolean;
  readonly long: boolean;
}

export interface AppealBan {
  readonly id: string;
  readonly memberId: string;
  readonly bannedAt: number;
  readonly isStillBanned: boolean;
  readonly hardBan: boolean;
}

export interface AppealHistoryItem {
  readonly id: string;
  readonly banId: string;
  readonly status: "open" | "accepted" | "rejected" | "withdrawn";
  readonly submittedAt: number;
  readonly decidedAt: number | null;
}

export interface AppealPolicy {
  readonly enabled: boolean;
  readonly waitAfterBanMs: number;
  readonly cooldownAfterRejectionMs: number;
  readonly maximumPerBan: number;
  readonly allowHardBans: boolean;
}

export interface AppealEligibilityInput {
  readonly authenticatedMemberId: string;
  readonly requestedMemberId: string;
  readonly ban: AppealBan | null;
  readonly now: number;
  readonly blockedMemberIds: ReadonlySet<string>;
  readonly history: readonly AppealHistoryItem[];
}

export type AppealEligibility =
  | Readonly<{ allowed: true }>
  | Readonly<{
      allowed: false;
      reason:
        | "disabled"
        | "identity_mismatch"
        | "not_banned"
        | "blocked"
        | "too_soon"
        | "limit_reached"
        | "cooldown"
        | "hard_ban";
      retryAt?: number;
    }>;

export interface AppealAnswer {
  readonly questionId: string;
  readonly value: string;
}

export interface ValidatedAppealAnswers {
  readonly safePlainText: true;
  readonly answers: readonly AppealAnswer[];
}

export class AppealSubmissionLimiter {
  readonly #member = new Map<string, readonly number[]>();
  readonly #address = new Map<string, readonly number[]>();
  readonly #windowMs: number;
  readonly #memberLimit: number;
  readonly #addressLimit: number;

  constructor(windowMs: number, memberLimit: number, addressLimit: number) {
    if (
      !Number.isInteger(windowMs) ||
      windowMs <= 0 ||
      !Number.isInteger(memberLimit) ||
      memberLimit <= 0 ||
      !Number.isInteger(addressLimit) ||
      addressLimit <= 0
    ) {
      throw new Error("Appeal rate limits must be positive integers.");
    }
    this.#windowMs = windowMs;
    this.#memberLimit = memberLimit;
    this.#addressLimit = addressLimit;
  }

  check(memberId: string, address: string, now: number): "allowed" | "limited" {
    if (!memberId || !address || !Number.isFinite(now)) {
      throw new Error("Rate-limit member, address, and time are required.");
    }
    return this.record(this.#member, memberId, now, this.#memberLimit) ||
      this.record(this.#address, address, now, this.#addressLimit)
      ? "limited"
      : "allowed";
  }

  private record(
    store: Map<string, readonly number[]>,
    key: string,
    now: number,
    limit: number,
  ): boolean {
    const recent = (store.get(key) ?? []).filter((time) => time >= now - this.#windowMs);
    if (recent.length >= limit) return true;
    store.set(key, [...recent, now]);
    return false;
  }
}

export function evaluateAppealEligibility(
  input: AppealEligibilityInput,
  policy: AppealPolicy,
): AppealEligibility {
  validatePolicy(policy);
  if (!policy.enabled) return { allowed: false, reason: "disabled" };
  if (input.authenticatedMemberId !== input.requestedMemberId) {
    return { allowed: false, reason: "identity_mismatch" };
  }
  if (
    input.ban === null ||
    !input.ban.isStillBanned ||
    input.ban.memberId !== input.authenticatedMemberId
  ) {
    return { allowed: false, reason: "not_banned" };
  }
  if (input.blockedMemberIds.has(input.authenticatedMemberId)) {
    return { allowed: false, reason: "blocked" };
  }
  if (input.ban.hardBan && !policy.allowHardBans) {
    return { allowed: false, reason: "hard_ban" };
  }
  const eligibleAt = input.ban.bannedAt + policy.waitAfterBanMs;
  if (input.now < eligibleAt) return { allowed: false, reason: "too_soon", retryAt: eligibleAt };

  const history = input.history.filter((appeal) => appeal.banId === input.ban?.id);
  if (history.some((appeal) => appeal.status === "open")) {
    return { allowed: false, reason: "limit_reached" };
  }
  if (history.length >= policy.maximumPerBan) {
    return { allowed: false, reason: "limit_reached" };
  }
  const lastRejection = history
    .filter((appeal) => appeal.status === "rejected" && appeal.decidedAt !== null)
    .map((appeal) => appeal.decidedAt as number)
    .sort((left, right) => right - left)[0];
  if (lastRejection !== undefined) {
    const retryAt = lastRejection + policy.cooldownAfterRejectionMs;
    if (input.now < retryAt) return { allowed: false, reason: "cooldown", retryAt };
  }
  return { allowed: true };
}

export function validateAppealAnswers(
  questions: readonly AppealQuestion[],
  answers: readonly AppealAnswer[],
): ValidatedAppealAnswers {
  const questionIds = new Set<string>();
  for (const question of questions) {
    if (
      !question.id ||
      questionIds.has(question.id) ||
      question.text.length === 0 ||
      question.text.length > 500
    ) {
      throw new Error("Appeal questions must be unique and bounded.");
    }
    questionIds.add(question.id);
  }
  if (answers.length > questions.length) {
    throw new Error("Appeal contains more answers than questions.");
  }
  const answerIds = new Set<string>();
  const validated: AppealAnswer[] = [];
  for (const question of questions) {
    const answer = answers.find((candidate) => candidate.questionId === question.id);
    if (answer === undefined) {
      if (question.required) throw new Error(`Required answer "${question.id}" is missing.`);
      continue;
    }
    if (answerIds.has(answer.questionId)) {
      throw new Error(`Answer "${answer.questionId}" was provided more than once.`);
    }
    answerIds.add(answer.questionId);
    const maximum = question.long ? 8_000 : 1_000;
    if (answer.value.length > maximum || hasUnsafeControlCharacters(answer.value)) {
      throw new Error(`Answer "${answer.questionId}" is unsafe or too long.`);
    }
    validated.push({ ...answer });
  }
  for (const answer of answers) {
    if (!questionIds.has(answer.questionId)) {
      throw new Error(`Answer references unknown question "${answer.questionId}".`);
    }
  }
  return { safePlainText: true, answers: validated };
}

function validatePolicy(policy: AppealPolicy): void {
  if (
    !Number.isInteger(policy.waitAfterBanMs) ||
    policy.waitAfterBanMs < 0 ||
    !Number.isInteger(policy.cooldownAfterRejectionMs) ||
    policy.cooldownAfterRejectionMs < 0 ||
    !Number.isInteger(policy.maximumPerBan) ||
    policy.maximumPerBan < 1 ||
    policy.maximumPerBan > 20
  ) {
    throw new Error("Appeal policy bounds are invalid.");
  }
}

function hasUnsafeControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if ((code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31)) {
      return true;
    }
  }
  return false;
}
