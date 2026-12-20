export interface CountingConfiguration {
  readonly mode: "strict" | "relaxed";
  readonly savesPerDay: number;
  readonly allowExpressions: boolean;
  readonly nonNumberAction: "delete" | "ignore";
  readonly milestoneRoles?: Readonly<Record<string, string>>;
}

export interface CountingMemberStats {
  readonly correct: number;
  readonly mistakes: number;
}

export interface CountingSnapshot {
  readonly current: number;
  readonly lastCounterId?: string;
  readonly lastMessageId?: string;
  readonly record: number;
  readonly revision: number;
  readonly savesRemaining: number;
  readonly refillDay?: string;
  readonly configuration: CountingConfiguration;
  readonly memberStats: Readonly<Record<string, CountingMemberStats>>;
}

export interface CountingMessage {
  readonly id: string;
  readonly authorId: string;
  readonly content: string;
  readonly authorIsBot: boolean;
  readonly webhookId?: string;
  readonly expectedRevision?: number;
  readonly timestamp: number;
}

export type CountingDecision =
  | Readonly<{
      kind: "accepted";
      value: number;
      reaction: "tick" | "milestone";
      milestoneRoleId?: string;
      revision: number;
    }>
  | Readonly<{
      kind: "rejected";
      action: "delete" | "reset" | "ignore";
      reason: "wrong_number" | "double_count" | "not_a_number" | "late_duplicate";
      resetTo?: number;
      saveUsed?: boolean;
      revision: number;
      noLog: true;
    }>
  | Readonly<{ kind: "ignored"; reason: "bot_or_webhook" }>;

export type CountingMutationDecision =
  | Readonly<{
      kind: "remind";
      current: number;
      message: string;
      replacement: true;
      noLog: true;
    }>
  | Readonly<{ kind: "none" }>;

export class CountingStateMachine {
  #current: number;
  #lastCounterId: string | undefined;
  #lastMessageId: string | undefined;
  #record: number;
  #revision = 0;
  #savesRemaining: number;
  #refillDay: string | undefined;
  #configuration: CountingConfiguration;
  readonly #stats = new Map<string, CountingMemberStats>();

  constructor(configuration: CountingConfiguration, restored: Partial<CountingSnapshot> = {}) {
    this.#configuration = validateConfiguration(configuration);
    this.#current = safeCount(restored.current ?? 0, "current count");
    this.#record = Math.max(this.#current, safeCount(restored.record ?? this.#current, "record"));
    this.#lastCounterId = restored.lastCounterId;
    this.#lastMessageId = restored.lastMessageId;
    this.#revision = nonNegativeInteger(restored.revision ?? 0, "revision");
    this.#savesRemaining = Math.min(
      this.#configuration.savesPerDay,
      nonNegativeInteger(restored.savesRemaining ?? this.#configuration.savesPerDay, "saves"),
    );
    this.#refillDay = restored.refillDay;
    for (const [memberId, stats] of Object.entries(restored.memberStats ?? {})) {
      this.#stats.set(memberId, {
        correct: nonNegativeInteger(stats.correct, "correct count"),
        mistakes: nonNegativeInteger(stats.mistakes, "mistake count"),
      });
    }
  }

  get state(): CountingSnapshot {
    return {
      current: this.#current,
      record: this.#record,
      revision: this.#revision,
      savesRemaining: this.#savesRemaining,
      configuration: structuredClone(this.#configuration),
      memberStats: Object.fromEntries(
        [...this.#stats].map(([id, stats]) => [id, structuredClone(stats)]),
      ),
      ...(this.#lastCounterId !== undefined ? { lastCounterId: this.#lastCounterId } : {}),
      ...(this.#lastMessageId !== undefined ? { lastMessageId: this.#lastMessageId } : {}),
      ...(this.#refillDay !== undefined ? { refillDay: this.#refillDay } : {}),
    };
  }

  process(message: CountingMessage): CountingDecision {
    if (message.authorIsBot || message.webhookId !== undefined) {
      return { kind: "ignored", reason: "bot_or_webhook" };
    }
    this.refillSaves(message.timestamp);
    if (message.expectedRevision !== undefined && message.expectedRevision !== this.#revision) {
      return this.reject("late_duplicate", "delete", false, message.authorId);
    }

    const parsed = parseCountingValue(message.content, this.#configuration.allowExpressions);
    if (parsed.kind === "invalid") {
      return this.reject(
        "not_a_number",
        this.#configuration.nonNumberAction,
        this.#configuration.nonNumberAction === "ignore" ? false : true,
        message.authorId,
      );
    }
    if (message.authorId === this.#lastCounterId) {
      return this.reject("double_count", this.mistakeAction(), true, message.authorId);
    }
    if (parsed.value !== this.#current + 1) {
      return this.reject("wrong_number", this.mistakeAction(), true, message.authorId);
    }

    this.#current = parsed.value;
    this.#record = Math.max(this.#record, parsed.value);
    this.#lastCounterId = message.authorId;
    this.#lastMessageId = message.id;
    this.#revision += 1;
    this.incrementStats(message.authorId, "correct");
    const milestoneRoleId = this.#configuration.milestoneRoles?.[String(parsed.value)];
    return {
      kind: "accepted",
      value: parsed.value,
      reaction: milestoneRoleId !== undefined ? "milestone" : "tick",
      revision: this.#revision,
      ...(milestoneRoleId !== undefined ? { milestoneRoleId } : {}),
    };
  }

  onLatestMutation(messageId: string): CountingMutationDecision {
    if (messageId !== this.#lastMessageId) return { kind: "none" };
    return {
      kind: "remind",
      current: this.#current,
      message: `The current count is ${this.#current}.`,
      replacement: true,
      noLog: true,
    };
  }

  setCurrent(value: number, lastCounterId?: string): void {
    this.#current = safeCount(value, "current count");
    this.#record = Math.max(this.#record, this.#current);
    this.#revision += 1;
    this.#lastCounterId = lastCounterId;
    this.#lastMessageId = undefined;
  }

  recover(
    input: Readonly<{
      current: number;
      lastCounterId?: string;
      lastMessageId: string;
    }>,
  ): CountingDecision | undefined {
    const value = safeCount(input.current, "recovered count");
    if (value <= this.#current) return undefined;
    this.#current = value;
    this.#record = Math.max(this.#record, value);
    this.#lastCounterId = input.lastCounterId;
    this.#lastMessageId = input.lastMessageId;
    this.#revision += 1;
    return {
      kind: "accepted",
      value,
      reaction: "tick",
      revision: this.#revision,
    };
  }

  private mistakeAction(): "delete" | "reset" {
    return this.#configuration.mode === "strict" ? "reset" : "delete";
  }

  private reject(
    reason: Extract<CountingDecision, { kind: "rejected" }>["reason"],
    requestedAction: "delete" | "reset" | "ignore",
    countMistake: boolean,
    memberId: string,
  ): Extract<CountingDecision, { kind: "rejected" }> {
    let action = requestedAction;
    let saveUsed = false;
    if (action === "reset" && this.#savesRemaining > 0) {
      this.#savesRemaining -= 1;
      action = "delete";
      saveUsed = true;
    } else if (action === "reset") {
      this.#current = 0;
      this.#lastCounterId = undefined;
      this.#lastMessageId = undefined;
      this.#revision += 1;
    }
    if (countMistake) this.incrementStats(memberId, "mistakes");
    return {
      kind: "rejected",
      action,
      reason,
      revision: this.#revision,
      noLog: true,
      ...(action === "reset" ? { resetTo: 0 } : {}),
      ...(saveUsed ? { saveUsed: true } : {}),
    };
  }

  private refillSaves(timestamp: number): void {
    const day = new Date(timestamp).toISOString().slice(0, 10);
    if (this.#refillDay !== day) {
      this.#refillDay = day;
      this.#savesRemaining = this.#configuration.savesPerDay;
    }
  }

  private incrementStats(memberId: string, key: keyof CountingMemberStats): void {
    const previous = this.#stats.get(memberId) ?? { correct: 0, mistakes: 0 };
    this.#stats.set(memberId, { ...previous, [key]: previous[key] + 1 });
  }
}

export function parseCountingValue(
  source: string,
  allowExpressions: boolean,
): Readonly<{ kind: "valid"; value: number } | { kind: "invalid" }> {
  const normalized = source.trim();
  if (normalized.length === 0 || normalized.length > 256) return { kind: "invalid" };
  if (/^[0-9]+$/u.test(normalized)) {
    const value = Number(normalized);
    return Number.isSafeInteger(value) && value <= 1_000_000_000_000
      ? { kind: "valid", value }
      : { kind: "invalid" };
  }
  if (!allowExpressions) return { kind: "invalid" };
  try {
    const value = evaluateSafeExpression(normalized);
    return Number.isSafeInteger(value) && value >= 0
      ? { kind: "valid", value }
      : { kind: "invalid" };
  } catch {
    return { kind: "invalid" };
  }
}

export function evaluateSafeExpression(source: string): number {
  if (source.length === 0 || source.length > 256 || !/^[0-9+\-*/%()\s]+$/u.test(source)) {
    throw new Error("The counting expression contains an unsupported token.");
  }
  const tokens = source.match(/\d+|[()+\-*/%]/gu) ?? [];
  let position = 0;
  let depth = 0;
  const expression = (): number => termFirst();
  const termFirst = (): number => {
    let value = factor();
    while (tokens[position] === "+" || tokens[position] === "-") {
      const operator = tokens[position++];
      const right = factor();
      value = operator === "+" ? value + right : value - right;
      checked(value);
    }
    return value;
  };
  const factor = (): number => {
    let value = primary();
    while (tokens[position] === "*" || tokens[position] === "/" || tokens[position] === "%") {
      const operator = tokens[position++];
      const right = primary();
      if ((operator === "/" || operator === "%") && right === 0) {
        throw new Error("Division by zero is not allowed.");
      }
      value =
        operator === "*"
          ? value * right
          : operator === "/"
            ? Math.trunc(value / right)
            : value % right;
      checked(value);
    }
    return value;
  };
  const primary = (): number => {
    if (position >= tokens.length) throw new Error("The expression ended unexpectedly.");
    const token = tokens[position];
    if (token === "(") {
      position += 1;
      depth += 1;
      if (depth > 16) throw new Error("The expression is nested too deeply.");
      const value = expression();
      depth -= 1;
      if (tokens[position] !== ")") throw new Error("A closing parenthesis is missing.");
      position += 1;
      return value;
    }
    if (token === "+" || token === "-") {
      position += 1;
      const value = primary();
      return token === "-" ? -value : value;
    }
    if (token === undefined || !/^\d+$/u.test(token)) {
      throw new Error("The expression is missing a number.");
    }
    position += 1;
    const value = Number(token);
    checked(value);
    return value;
  };
  const result = expression();
  if (position !== tokens.length) throw new Error("The expression has trailing tokens.");
  checked(result);
  return result;
}

function validateConfiguration(configuration: CountingConfiguration): CountingConfiguration {
  if (configuration.mode !== "strict" && configuration.mode !== "relaxed") {
    throw new Error("Counting mode is invalid.");
  }
  if (
    !Number.isInteger(configuration.savesPerDay) ||
    configuration.savesPerDay < 0 ||
    configuration.savesPerDay > 100
  ) {
    throw new Error("Counting saves per day must be from 0 to 100.");
  }
  return structuredClone(configuration);
}

function checked(value: number): void {
  if (!Number.isFinite(value) || Math.abs(value) > 1_000_000_000_000) {
    throw new Error("The expression result exceeds the counting limit.");
  }
}

function safeCount(value: number, label: string): number {
  return nonNegativeInteger(value, label);
}

function nonNegativeInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000_000) {
    throw new Error(`${label} is invalid.`);
  }
  return value;
}
