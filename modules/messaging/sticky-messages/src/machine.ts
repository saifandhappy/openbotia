export const MINIMUM_STICKY_DEBOUNCE_MS = 3_000;

export type StickyMode = "messages" | "time";

export interface StickyConfiguration {
  readonly mode: StickyMode;
  readonly threshold: number;
  readonly debounceMs: number;
  readonly quietGapMs?: number;
  readonly script: string;
  readonly paused?: boolean;
  readonly currentPostId?: string;
}

export interface StickyMessageEvent {
  readonly messageId: string;
  readonly authorIsBot: boolean;
  readonly isSystem: boolean;
  readonly isCountingMessage?: boolean;
}

export type StickyDecision =
  | Readonly<{ kind: "ignored"; reason: "bot" | "system" | "sticky" | "paused" }>
  | Readonly<{ kind: "wait"; readyAt: number }>
  | Readonly<{ kind: "none" }>
  | Readonly<{
      kind: "repost";
      deleteMessageId?: string;
      script: string;
      suppressNotifications: true;
      allowedMentions: readonly never[];
      noLog: true;
      noFeatureDispatch: true;
    }>;

export interface StickyRuntimeState {
  readonly phase: "idle" | "pending" | "reposting";
  readonly configuration: StickyConfiguration;
  readonly messagesSincePost: number;
  readonly readyAt?: number;
  readonly lastRepostedAt?: number;
  readonly currentPostId?: string;
}

export class StickyStateMachine {
  #phase: StickyRuntimeState["phase"] = "idle";
  #configuration: StickyConfiguration;
  #messagesSincePost = 0;
  #readyAt: number | undefined;
  #lastRepostedAt: number | undefined;
  #currentPostId: string | undefined;

  constructor(configuration: StickyConfiguration, restored?: Partial<StickyRuntimeState>) {
    this.#configuration = validateConfiguration(configuration);
    this.#currentPostId = configuration.currentPostId;
    if (restored?.messagesSincePost !== undefined) {
      this.#messagesSincePost = restored.messagesSincePost;
    }
    if (restored?.lastRepostedAt !== undefined) this.#lastRepostedAt = restored.lastRepostedAt;
    if (restored?.currentPostId !== undefined) this.#currentPostId = restored.currentPostId;
    if (restored?.readyAt !== undefined) {
      this.#readyAt = restored.readyAt;
      this.#phase = "pending";
    }
  }

  get state(): StickyRuntimeState {
    return {
      phase: this.#phase,
      configuration: structuredClone(this.#configuration),
      messagesSincePost: this.#messagesSincePost,
      ...(this.#readyAt !== undefined ? { readyAt: this.#readyAt } : {}),
      ...(this.#lastRepostedAt !== undefined ? { lastRepostedAt: this.#lastRepostedAt } : {}),
      ...(this.#currentPostId !== undefined ? { currentPostId: this.#currentPostId } : {}),
    };
  }

  onMessage(event: StickyMessageEvent, now: number): StickyDecision {
    if (this.#configuration.paused) return { kind: "ignored", reason: "paused" };
    if (event.authorIsBot) return { kind: "ignored", reason: "bot" };
    if (event.isSystem) return { kind: "ignored", reason: "system" };
    if (event.messageId === this.#currentPostId) return { kind: "ignored", reason: "sticky" };

    this.#messagesSincePost += 1;
    if (this.#phase === "reposting")
      return { kind: "wait", readyAt: now + this.#configuration.debounceMs };

    const eligible =
      this.#configuration.mode === "messages"
        ? this.#messagesSincePost >= this.#configuration.threshold
        : (this.#lastRepostedAt ?? 0) + this.#configuration.threshold <= now;
    if (!eligible) return { kind: "none" };

    const firstEligible = this.#readyAt ?? now;
    this.#readyAt = Math.max(
      firstEligible,
      (this.#lastRepostedAt ?? Number.NEGATIVE_INFINITY) + this.#configuration.debounceMs,
      now + this.#configuration.debounceMs,
    );
    this.#phase = "pending";
    return { kind: "wait", readyAt: this.#readyAt };
  }

  poll(now: number): StickyDecision {
    if (this.#configuration.paused) return { kind: "ignored", reason: "paused" };
    if (this.#phase !== "pending" || this.#readyAt === undefined || now < this.#readyAt) {
      return this.#readyAt === undefined
        ? { kind: "none" }
        : { kind: "wait", readyAt: this.#readyAt };
    }
    this.#phase = "reposting";
    return {
      kind: "repost",
      ...(this.#currentPostId !== undefined ? { deleteMessageId: this.#currentPostId } : {}),
      script: this.#configuration.script,
      suppressNotifications: true,
      allowedMentions: [],
      noLog: true,
      noFeatureDispatch: true,
    };
  }

  completeRepost(messageId: string, now: number): void {
    if (this.#phase !== "reposting") {
      throw new Error("A sticky repost may only complete from the reposting phase.");
    }
    this.#currentPostId = messageId;
    this.#lastRepostedAt = now;
    this.#messagesSincePost = 0;
    this.#readyAt = undefined;
    this.#phase = "idle";
  }

  failRepost(now: number): number {
    if (this.#phase !== "reposting") {
      throw new Error("A sticky repost may only fail from the reposting phase.");
    }
    this.#phase = "pending";
    this.#readyAt = now + this.#configuration.debounceMs;
    return this.#readyAt;
  }

  pause(): void {
    this.#configuration = { ...this.#configuration, paused: true };
  }

  resume(): void {
    this.#configuration = { ...this.#configuration, paused: false };
  }
}

export function parseStickyMode(
  input: string,
  now = Date.now(),
): Readonly<{
  mode: StickyMode;
  threshold: number;
}> {
  const normalized = input.trim().toLocaleLowerCase();
  const tokens = normalized.split(/\s+/u);
  if (tokens.length !== 3 || tokens[0] !== "mode") {
    throw new Error('Sticky mode syntax is "mode <messages|time> <value>".');
  }
  if (tokens[1] !== "messages" && tokens[1] !== "time") {
    throw new Error("Sticky mode must be messages or time.");
  }
  const raw = tokens[2] ?? "";
  let threshold: number;
  if (tokens[1] === "messages") {
    threshold = Number(raw);
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 1_000) {
      throw new Error("Sticky message threshold must be from 1 to 1000.");
    }
  } else {
    const match = /^(\d+)(s|m|h)$/u.exec(raw);
    const amount = Number(match?.[1]);
    const multiplier = { s: 1_000, m: 60_000, h: 3_600_000 }[match?.[2] as "s" | "m" | "h"];
    if (!Number.isInteger(amount) || amount < 1 || multiplier === undefined) {
      throw new Error("Sticky time threshold must use seconds, minutes, or hours.");
    }
    threshold = amount * multiplier;
    if (threshold < MINIMUM_STICKY_DEBOUNCE_MS || threshold > 30 * 86_400_000) {
      throw new Error("Sticky time threshold must be from 3 seconds to 30 days.");
    }
  }
  if (!Number.isSafeInteger(now + threshold)) throw new Error("Sticky threshold is too large.");
  return { mode: tokens[1], threshold };
}

function validateConfiguration(configuration: StickyConfiguration): StickyConfiguration {
  if (configuration.script.length === 0 || configuration.script.length > 12_000) {
    throw new Error("Sticky scripts must contain 1 to 12000 characters.");
  }
  if (
    !Number.isInteger(configuration.debounceMs) ||
    configuration.debounceMs < MINIMUM_STICKY_DEBOUNCE_MS ||
    configuration.debounceMs > 60_000
  ) {
    throw new Error("Sticky debounce must be from 3000 to 60000 milliseconds.");
  }
  if (
    configuration.quietGapMs !== undefined &&
    (!Number.isInteger(configuration.quietGapMs) ||
      configuration.quietGapMs < 0 ||
      configuration.quietGapMs > configuration.debounceMs)
  ) {
    throw new Error("Sticky quiet gap must be within the debounce interval.");
  }
  const validThreshold =
    configuration.mode === "messages"
      ? Number.isInteger(configuration.threshold) &&
        configuration.threshold >= 1 &&
        configuration.threshold <= 1_000
      : Number.isInteger(configuration.threshold) &&
        configuration.threshold >= MINIMUM_STICKY_DEBOUNCE_MS &&
        configuration.threshold <= 30 * 86_400_000;
  if (!validThreshold) throw new Error("Sticky mode threshold is invalid.");
  return structuredClone(configuration);
}
