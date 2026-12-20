export type AfkScope = "server" | "global";

export interface AfkReasonSafety {
  readonly status: "allowed" | "denied" | "not_configured";
  readonly reason?: string;
}

export interface AfkRecord {
  readonly memberId: string;
  readonly guildId?: string;
  readonly scope: AfkScope;
  readonly reason: string;
  readonly startedAt: number;
  readonly returnAt?: number;
  readonly dmMentions: boolean;
  readonly originalNickname?: string;
  readonly mentions: readonly AfkMention[];
}

export interface AfkMention {
  readonly actorId: string;
  readonly channelId: string;
  readonly messageId: string;
  readonly jumpUrl: string;
  readonly excerpt: string;
  readonly timestamp: number;
}

export interface MentionMessage {
  readonly messageId: string;
  readonly channelId: string;
  readonly guildId: string;
  readonly actorId: string;
  readonly mentionedMemberIds: readonly string[];
  readonly content: string;
  readonly authorIsBot: boolean;
  readonly isMassMention: boolean;
  readonly jumpUrl: string;
  readonly timestamp: number;
}

export interface AfkMentionPlan {
  readonly kind: "mention_reply";
  readonly afkMemberId: string;
  readonly scope: AfkScope;
  readonly content: string;
  readonly deleteAfterSeconds: 10;
  readonly directMessage: boolean;
  readonly allowedMentions: readonly never[];
}

export interface AfkReturnPlan {
  readonly kind: "returned";
  readonly memberId: string;
  readonly awayForMs: number;
  readonly mentionCount: number;
  readonly mentions: readonly AfkMention[];
  readonly content: string;
}

const MENTION_COOLDOWN_MS = 5 * 60_000;
const RETURN_GRACE_MS = 5_000;
const MAX_MENTIONS = 25;

export class AfkStateMachine {
  readonly #records = new Map<string, AfkRecord>();
  readonly #mentionCooldowns = new Map<string, number>();
  readonly #maxReasonLength: number;

  constructor(maxReasonLength = 500) {
    if (!Number.isInteger(maxReasonLength) || maxReasonLength < 1 || maxReasonLength > 2_000) {
      throw new Error("AFK reason maximum is invalid.");
    }
    this.#maxReasonLength = maxReasonLength;
  }

  set(
    input: Readonly<{
      memberId: string;
      guildId: string;
      scope: AfkScope;
      reason: string;
      now: number;
      returnAt?: number;
      dmMentions?: boolean;
      originalNickname?: string;
      safety?: AfkReasonSafety;
    }>,
  ): AfkRecord {
    const reason = sanitizeAfkReason(input.reason, this.#maxReasonLength);
    if (reason.length > 0) {
      if (input.safety?.status === "not_configured" || input.safety === undefined) {
        throw new Error(
          "AFK reason filtering is unavailable: automod word and link checks are not configured.",
        );
      }
      if (input.safety.status === "denied") {
        throw new Error(`AFK reason was rejected: ${input.safety.reason ?? "unsafe content"}.`);
      }
    }
    if (input.returnAt !== undefined && input.returnAt <= input.now) {
      throw new Error("AFK return time must be in the future.");
    }
    const scopeKey = this.scopeKey(input.memberId, input.scope, input.guildId);
    const record: AfkRecord = {
      memberId: input.memberId,
      scope: input.scope,
      reason: reason || "Away",
      startedAt: input.now,
      dmMentions: input.dmMentions ?? false,
      mentions: [],
      ...(input.scope === "server" ? { guildId: input.guildId } : {}),
      ...(input.returnAt !== undefined ? { returnAt: input.returnAt } : {}),
      ...(input.originalNickname !== undefined ? { originalNickname: input.originalNickname } : {}),
    };
    this.#records.set(scopeKey, record);
    return structuredClone(record);
  }

  active(memberId: string, guildId: string, now: number): AfkRecord | undefined {
    const serverKey = this.scopeKey(memberId, "server", guildId);
    const globalKey = this.scopeKey(memberId, "global", guildId);
    for (const key of [serverKey, globalKey]) {
      const record = this.#records.get(key);
      if (!record) continue;
      if (record.returnAt !== undefined && record.returnAt <= now) {
        this.#records.delete(key);
        continue;
      }
      return structuredClone(record);
    }
    return undefined;
  }

  mention(message: MentionMessage): readonly AfkMentionPlan[] {
    if (message.authorIsBot || message.isMassMention) return [];
    const plans: AfkMentionPlan[] = [];
    for (const memberId of new Set(message.mentionedMemberIds)) {
      if (memberId === message.actorId) continue;
      const record = this.active(memberId, message.guildId, message.timestamp);
      if (!record) continue;
      const cooldownKey = `${record.scope}\0${memberId}\0${message.actorId}`;
      const nextAllowed = this.#mentionCooldowns.get(cooldownKey) ?? 0;
      if (message.timestamp < nextAllowed) continue;
      this.#mentionCooldowns.set(cooldownKey, message.timestamp + MENTION_COOLDOWN_MS);
      const mention: AfkMention = {
        actorId: message.actorId,
        channelId: message.channelId,
        messageId: message.messageId,
        jumpUrl: message.jumpUrl,
        excerpt: sanitizeAfkExcerpt(message.content),
        timestamp: message.timestamp,
      };
      const updated = {
        ...record,
        mentions: [...record.mentions, mention].slice(-MAX_MENTIONS),
      };
      this.#records.set(this.scopeKey(memberId, record.scope, message.guildId), updated);
      const awayFor = formatDuration(message.timestamp - record.startedAt);
      const expected =
        record.returnAt === undefined
          ? ""
          : ` and expects to return <t:${Math.floor(record.returnAt / 1_000)}:R>`;
      plans.push({
        kind: "mention_reply",
        afkMemberId: memberId,
        scope: record.scope,
        content: `${memberId} is AFK: ${record.reason} (${awayFor} away${expected}).`,
        deleteAfterSeconds: 10,
        directMessage: record.dmMentions,
        allowedMentions: [],
      });
    }
    return plans;
  }

  onMemberMessage(
    input: Readonly<{
      memberId: string;
      guildId: string;
      timestamp: number;
      isAfkCommand: boolean;
    }>,
  ): AfkReturnPlan | undefined {
    const record = this.active(input.memberId, input.guildId, input.timestamp);
    if (!record || input.isAfkCommand || input.timestamp - record.startedAt < RETURN_GRACE_MS) {
      return undefined;
    }
    this.#records.delete(this.scopeKey(record.memberId, record.scope, input.guildId));
    const awayForMs = input.timestamp - record.startedAt;
    const mentionCount = record.mentions.length;
    return {
      kind: "returned",
      memberId: record.memberId,
      awayForMs,
      mentionCount,
      mentions: structuredClone(record.mentions),
      content: `Welcome back after ${formatDuration(awayForMs)}. You received ${mentionCount} mention${mentionCount === 1 ? "" : "s"} while away.`,
    };
  }

  end(memberId: string, guildId: string): boolean {
    return (
      this.#records.delete(this.scopeKey(memberId, "server", guildId)) ||
      this.#records.delete(this.scopeKey(memberId, "global", guildId))
    );
  }

  list(guildId: string, now: number): readonly AfkRecord[] {
    const records: AfkRecord[] = [];
    for (const [key, record] of this.#records) {
      if (record.returnAt !== undefined && record.returnAt <= now) {
        this.#records.delete(key);
        continue;
      }
      if (record.scope === "global" || record.guildId === guildId)
        records.push(structuredClone(record));
    }
    return records;
  }

  expire(now: number): readonly AfkRecord[] {
    const expired: AfkRecord[] = [];
    for (const [key, record] of this.#records) {
      if (record.returnAt !== undefined && record.returnAt <= now) {
        expired.push(structuredClone(record));
        this.#records.delete(key);
      }
    }
    return expired;
  }

  private scopeKey(memberId: string, scope: AfkScope, guildId: string): string {
    return `${scope === "global" ? "global" : `guild:${guildId}`}\0${memberId}`;
  }
}

export function parseAfkCommand(
  source: string,
  now: number,
): Readonly<{
  scope: AfkScope;
  returnAt?: number;
  reason: string;
}> {
  const normalized = source.trim();
  const tokens = normalized.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/gu) ?? [];
  let scope: AfkScope = "server";
  let returnAt: number | undefined;
  const reason: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    if (token === "--global") {
      scope = "global";
    } else if (token === "scope") {
      const value = tokens[index + 1];
      if (value !== "server" && value !== "global")
        throw new Error("AFK scope is server or global.");
      scope = value;
      index += 1;
    } else if (token === "until") {
      const value = tokens[index + 1];
      if (value === undefined) throw new Error("AFK until needs a duration or ISO time.");
      index += 1;
      const parsed = Date.parse(value);
      returnAt = Number.isFinite(parsed) ? parsed : now + parseAfkDuration(value);
      if (returnAt <= now) throw new Error("AFK return time must be in the future.");
    } else {
      reason.push(token.replace(/^(['"])(.*)\1$/u, "$2"));
    }
  }
  return {
    scope,
    ...(returnAt !== undefined ? { returnAt } : {}),
    reason: reason.join(" "),
  };
}

export function sanitizeAfkReason(reason: string, maximumLength = 500): string {
  const sanitized = stripControlCharacters(reason)
    .replace(/@(everyone|here)/giu, "@\u200B$1")
    .replace(/<@!?(\d+)>/gu, "<@\u200B$1>")
    .replace(/<@&(\d+)>/gu, "<@\u200B&$1>")
    .replace(/\s+/gu, " ")
    .trim();
  if (sanitized.length > maximumLength)
    throw new Error(`AFK reason exceeds ${maximumLength} characters.`);
  return sanitized;
}

function sanitizeAfkExcerpt(content: string): string {
  return sanitizeAfkReason(content, 500).slice(0, 500);
}

function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  if (totalSeconds < 3_600) return `${Math.floor(totalSeconds / 60)}m`;
  if (totalSeconds < 86_400) return `${Math.floor(totalSeconds / 3_600)}h`;
  return `${Math.floor(totalSeconds / 86_400)}d`;
}

function parseAfkDuration(value: string): number {
  const units = { w: 7 * 86_400_000, d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000 } as const;
  let cursor = 0;
  let total = 0;
  const pattern = /(\d+(?:\.\d+)?)\s*([wdhms])/gy;
  while (cursor < value.length) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(value);
    if (!match) throw new Error(`Invalid AFK duration "${value}".`);
    total += Number(match[1]) * units[match[2] as keyof typeof units];
    cursor = pattern.lastIndex;
  }
  if (!Number.isSafeInteger(total) || total <= 0)
    throw new Error(`Invalid AFK duration "${value}".`);
  return total;
}

function stripControlCharacters(value: string): string {
  return [...value]
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 32 || codePoint === 127 ? " " : character;
    })
    .join("");
}
