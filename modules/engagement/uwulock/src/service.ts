import { createHash } from "node:crypto";

export interface UwulockPolicy {
  policyReviewApproved: boolean;
  enabled: boolean;
  channelIds: readonly string[];
  rewritesPerHour: number;
  maxLockDurationMs: number;
  roulettePercent: number;
}

export interface Uwulock {
  memberId: string;
  setterId: string;
  guildId: string;
  style: string;
  intensity: number;
  createdAt: Date;
  expiresAt: Date;
}

export interface RewriteProtection {
  optedOut: boolean;
  protected: boolean;
  isBot: boolean;
  removedByAutomod: boolean;
  aiProcessingOptedOut?: boolean;
}

export interface RewriteStyle {
  name: string;
  rules: readonly { from: string; to: string }[];
  aiProvider: false;
}

export interface OriginalMessageLogAdapter {
  record(input: {
    guildId: string;
    channelId: string;
    memberId: string;
    originalText: string;
    reason: "uwulock";
  }): Promise<void>;
}

export interface RewriteDecision {
  rewrite: boolean;
  reason?: string;
  source: "lock" | "roulette" | "none";
}
const TOKEN_PATTERN =
  /```[\s\S]*?```|`[^`\n]*`|https?:\/\/[^\s<]+|(?:<@!?\d+>|<@&\d+>|<#\d+>|<a?:[A-Za-z0-9_]+:\d+>)|:\w{2,32}:|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;
const NUMBER_OR_NAME = /\b(?:\d+(?:[.,:+/-]\d+)*|[A-Z][A-Za-z'’-]{1,})\b/gu;

export const DEFAULT_UWULOCK_POLICY: UwulockPolicy = {
  policyReviewApproved: false,
  enabled: false,
  channelIds: [],
  rewritesPerHour: 30,
  maxLockDurationMs: 24 * 60 * 60_000,
  roulettePercent: 0,
};

export function createUwulock(
  input: Omit<Uwulock, "createdAt" | "expiresAt"> & {
    now: Date;
    durationMs: number;
  },
  policy: UwulockPolicy,
): Uwulock {
  if (!policy.policyReviewApproved || !policy.enabled) {
    throw new Error("Uwulock policy is not approved and enabled.");
  }
  if (!Number.isInteger(input.intensity) || input.intensity < 1 || input.intensity > 5) {
    throw new Error("Uwulock intensity must be between 1 and 5.");
  }
  if (input.durationMs <= 0 || input.durationMs > policy.maxLockDurationMs) {
    throw new Error("Uwulock duration exceeds the policy maximum.");
  }
  return {
    memberId: input.memberId,
    setterId: input.setterId,
    guildId: input.guildId,
    style: input.style,
    intensity: input.intensity,
    createdAt: new Date(input.now),
    expiresAt: new Date(input.now.getTime() + input.durationMs),
  };
}

export function rewriteUwu(input: string, intensity: number, style?: RewriteStyle): string {
  if (!Number.isInteger(intensity) || intensity < 1 || intensity > 5) {
    throw new Error("Uwulock intensity must be between 1 and 5.");
  }
  const protectedValues: string[] = [];
  const tokenized = input.replace(TOKEN_PATTERN, (token) => placeholder(protectedValues, token));
  const named = tokenized.replace(NUMBER_OR_NAME, (token) => placeholder(protectedValues, token));
  let rewritten = named.replace(/[A-Za-z]+(?:'[A-Za-z]+)?/gu, (word, offset: number) => {
    let result = word;
    if (intensity >= 1) {
      result = result
        .replace(/[rl]/g, (letter) => (letter === "r" ? "w" : "w"))
        .replace(/[RL]/g, (letter) => (letter === "R" ? "W" : "W"));
    }
    if (intensity >= 2 && offset % 5 === 0) {
      result = `${result[0]}-${result}`;
    }
    if (intensity >= 3 && result.length > 2 && /[aeiouy]$/iu.test(result)) {
      result = `${result}~`;
    }
    return result;
  });
  if (intensity >= 4) {
    rewritten = rewritten.replace(/[.!?](?:\s|$)/gu, (ending) => `${ending.trim()} uwu `);
  }
  if (intensity >= 5) {
    rewritten = rewritten.replace(/\bnot\b/giu, "nyot");
    rewritten = `${rewritten.trimEnd()} nya~`;
  }
  if (style) {
    for (const rule of style.rules) {
      rewritten = rewritten.replaceAll(rule.from, rule.to);
    }
  }
  return restorePlaceholders(rewritten, protectedValues);
}

export function decideRewrite(
  policy: UwulockPolicy,
  lock: Uwulock | undefined,
  protection: RewriteProtection,
  input: {
    guildId: string;
    channelId: string;
    messageId: string;
    memberId: string;
    now: Date;
    hourlyRewrites: number;
  },
): RewriteDecision {
  if (!policy.policyReviewApproved || !policy.enabled) {
    return { rewrite: false, source: "none", reason: "Uwulock is policy-gated and off." };
  }
  if (!policy.channelIds.includes(input.channelId)) {
    return { rewrite: false, source: "none", reason: "This channel is not enabled." };
  }
  if (
    protection.optedOut ||
    protection.protected ||
    protection.isBot ||
    protection.removedByAutomod
  ) {
    return { rewrite: false, source: "none", reason: "The member or message is protected." };
  }
  if (input.hourlyRewrites >= policy.rewritesPerHour) {
    return { rewrite: false, source: "none", reason: "The hourly rewrite cap was reached." };
  }
  if (
    lock &&
    lock.guildId === input.guildId &&
    lock.memberId === input.memberId &&
    lock.expiresAt > input.now
  ) {
    return { rewrite: true, source: "lock" };
  }
  if (
    policy.roulettePercent > 0 &&
    rouletteWins(
      `${input.guildId}:${input.channelId}:${input.messageId}:${input.memberId}`,
      policy.roulettePercent,
    )
  ) {
    return { rewrite: true, source: "roulette" };
  }
  return { rewrite: false, source: "none", reason: "No active lock or selected roulette event." };
}

export function rouletteWins(seed: string, percent: number): boolean {
  if (percent < 0.5 || percent > 20) {
    return false;
  }
  const value = createHash("sha256").update(seed).digest().readUInt32BE(0) / 0x1_0000_0000;
  return value < percent / 100;
}

export async function rewriteAndLog(
  input: {
    guildId: string;
    channelId: string;
    memberId: string;
    text: string;
    intensity: number;
    style?: RewriteStyle;
  },
  logger: OriginalMessageLogAdapter,
): Promise<{ content: string; label: string }> {
  await logger.record({
    guildId: input.guildId,
    channelId: input.channelId,
    memberId: input.memberId,
    originalText: input.text,
    reason: "uwulock",
  });
  return {
    content: rewriteUwu(input.text, input.intensity, input.style),
    label: "Rewritten by Uwulock",
  };
}

export function reverseUwulock(
  lock: Uwulock,
  protectedMember: boolean,
  hasReverseCard: boolean,
  now: Date,
): Uwulock | undefined {
  if (!hasReverseCard || protectedMember || lock.expiresAt <= now) {
    return undefined;
  }
  return {
    ...lock,
    memberId: lock.setterId,
    setterId: lock.memberId,
    createdAt: new Date(now),
    expiresAt: new Date(lock.expiresAt),
  };
}

export class UwulockHourlyLimiter {
  private readonly rewrites = new Map<string, readonly number[]>();
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  consume(guildId: string, nowMs: number): { allowed: boolean; count: number } {
    const current = (this.rewrites.get(guildId) ?? []).filter((time) => time > nowMs - 3_600_000);
    if (current.length >= this.limit) {
      this.rewrites.set(guildId, current);
      return { allowed: false, count: current.length };
    }
    const next = [...current, nowMs];
    this.rewrites.set(guildId, next);
    return { allowed: true, count: next.length };
  }
}

function placeholder(values: string[], token: string): string {
  const index = values.push(token) - 1;
  if (index > 0xf8ff - 0xe100) {
    throw new Error("The message has too many protected tokens.");
  }
  return `\uE000${String.fromCharCode(0xe100 + index)}\uE001`;
}

function restorePlaceholders(value: string, values: readonly string[]): string {
  return value.replace(
    /\uE000([\uE100-\uF8FF])\uE001/gu,
    (_match, marker: string) => values[marker.charCodeAt(0) - 0xe100] ?? "",
  );
}
