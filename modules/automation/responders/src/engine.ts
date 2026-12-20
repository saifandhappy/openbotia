export const RESPONDER_MATCH_MODES = [
  "contains",
  "word",
  "starts",
  "ends",
  "exact",
  "regex",
] as const;

export type ResponderMatchMode = (typeof RESPONDER_MATCH_MODES)[number];

export interface ResponderFlags {
  readonly strict?: boolean;
  readonly reply?: boolean;
  readonly deleteTrigger?: boolean;
  readonly selfDestructSeconds?: number;
  readonly cooldownSeconds?: number;
  readonly caseSensitive?: boolean;
  readonly directMessage?: boolean;
}

export interface ResponderRecord {
  readonly id: string;
  readonly trigger: string;
  readonly mode: ResponderMatchMode;
  readonly responseScript: string;
  readonly flags?: ResponderFlags;
  readonly allowedRoleIds?: readonly string[];
  readonly deniedRoleIds?: readonly string[];
  readonly allowedChannelIds?: readonly string[];
  readonly deniedChannelIds?: readonly string[];
  readonly paused?: boolean;
}

export interface IncomingMessage {
  readonly id: string;
  readonly content: string;
  readonly authorId: string;
  readonly channelId: string;
  readonly authorRoleIds: readonly string[];
  readonly authorIsBot: boolean;
  readonly webhookId?: string;
  readonly timestamp: number;
  readonly hasImage?: boolean;
  readonly hasSpoiler?: boolean;
  readonly hasEmoji?: boolean;
  readonly hasSticker?: boolean;
}

export interface AutoReactionRecord {
  readonly id: string;
  readonly keyword?: string;
  readonly event?: "images" | "spoilers" | "emojis" | "stickers";
  readonly channelId?: string;
  readonly emoji: readonly string[];
  readonly paused?: boolean;
}

export interface ResponderDecision {
  readonly kind: "matched";
  readonly responder: ResponderRecord;
  readonly matchedText: string;
  readonly actions: Readonly<{
    reply: boolean;
    deleteTrigger: boolean;
    directMessage: boolean;
    selfDestructSeconds?: number;
  }>;
}

export interface RejectedResponderMatch {
  readonly kind: "none";
  readonly reason: "bot_or_webhook" | "no_match" | "restricted" | "cooldown";
}

export type ResponderMatch = ResponderDecision | RejectedResponderMatch;

const MODE_PRIORITY: Record<ResponderMatchMode, number> = {
  exact: 0,
  starts: 1,
  ends: 1,
  word: 2,
  contains: 3,
  regex: 4,
};

const MAX_REGEX_LENGTH = 240;
const MAX_REGEX_BOUNDS = 100;

export class ResponderMatcher {
  readonly #responders: readonly ResponderRecord[];
  readonly #compiled: ReadonlyMap<string, RegExp | undefined>;
  readonly #cooldowns = new Map<string, number>();

  constructor(responders: readonly ResponderRecord[]) {
    const compiled = new Map<string, RegExp | undefined>();
    for (const responder of responders) {
      assertResponder(responder);
      if (responder.mode === "regex") {
        compiled.set(
          responder.id,
          compileSafeRegex(responder.trigger, responder.flags?.caseSensitive),
        );
      }
    }
    this.#compiled = compiled;
    this.#responders = [...responders].sort(compareResponders);
  }

  match(message: IncomingMessage, now = message.timestamp): ResponderMatch {
    if (message.authorIsBot || message.webhookId !== undefined) {
      return { kind: "none", reason: "bot_or_webhook" };
    }

    let restrictedMatch = false;
    for (const responder of this.#responders) {
      if (responder.paused) continue;
      const match = matchResponder(responder, message.content, this.#compiled.get(responder.id));
      if (!match) continue;
      if (!allowedForMessage(responder, message)) {
        restrictedMatch = true;
        continue;
      }

      const cooldownKey = `${responder.id}\0${message.channelId}`;
      const cooldownUntil = this.#cooldowns.get(cooldownKey) ?? 0;
      if (now < cooldownUntil) {
        return { kind: "none", reason: "cooldown" };
      }
      const cooldownSeconds = responder.flags?.cooldownSeconds ?? 5;
      this.#cooldowns.set(cooldownKey, now + cooldownSeconds * 1_000);
      return {
        kind: "matched",
        responder,
        matchedText: match,
        actions: {
          reply: responder.flags?.reply === true,
          deleteTrigger: responder.flags?.deleteTrigger === true,
          directMessage: responder.flags?.directMessage === true,
          ...(responder.flags?.selfDestructSeconds !== undefined
            ? { selfDestructSeconds: responder.flags.selfDestructSeconds }
            : {}),
        },
      };
    }

    return {
      kind: "none",
      reason: restrictedMatch ? "restricted" : "no_match",
    };
  }

  clearCooldowns(): void {
    this.#cooldowns.clear();
  }
}

export function compileSafeRegex(source: string, caseSensitive = false): RegExp {
  if (source.length === 0 || source.length > MAX_REGEX_LENGTH) {
    throw new Error(`Regex triggers must contain 1 to ${MAX_REGEX_LENGTH} characters.`);
  }
  if (source.includes("(?") || /(^|[^\\])\(/u.test(source) || /\\[1-9]/u.test(source)) {
    throw new Error("Regex lookarounds, captures, grouping, and backreferences are not allowed.");
  }
  if (/(^|[^\\])[?+*]/u.test(source) || /\{(\d+),?\}/u.test(source)) {
    throw new Error("Ambiguous or unbounded regex repetition is not allowed.");
  }
  for (const bound of source.matchAll(/\{(\d+)(?:,(\d+))?\}/gu)) {
    const minimum = Number(bound[1]);
    const maximum = bound[2] === undefined ? minimum : Number(bound[2]);
    if (!Number.isInteger(minimum) || minimum > MAX_REGEX_BOUNDS || maximum > MAX_REGEX_BOUNDS) {
      throw new Error(`Regex repetition is limited to ${MAX_REGEX_BOUNDS}.`);
    }
  }
  const quantifiedGroup = /\([^)]*(?:\[[^\]]+\]|[^)])(?:\d|\w|\s)\)[?+*{]/u;
  if (quantifiedGroup.test(source)) {
    throw new Error("Quantified groups are not allowed because they can backtrack.");
  }
  try {
    return new RegExp(source, caseSensitive ? "u" : "iu");
  } catch (error) {
    throw new Error(`Invalid regex: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
}

export function validateResponder(record: ResponderRecord): readonly string[] {
  const errors: string[] = [];
  if (record.id.length === 0) errors.push("id is required");
  if (record.trigger.length === 0 || record.trigger.length > 200) {
    errors.push("trigger must contain 1 to 200 characters");
  }
  if (!RESPONDER_MATCH_MODES.includes(record.mode)) errors.push("unknown match mode");
  if (record.responseScript.length === 0 || record.responseScript.length > 12_000) {
    errors.push("response script must contain 1 to 12000 characters");
  }
  const delay = record.flags?.selfDestructSeconds;
  if (delay !== undefined && (!Number.isInteger(delay) || delay < 1 || delay > 604_800)) {
    errors.push("self-destruct delay must be from 1 to 604800 seconds");
  }
  const cooldown = record.flags?.cooldownSeconds;
  if (
    cooldown !== undefined &&
    (!Number.isInteger(cooldown) || cooldown < 0 || cooldown > 86_400)
  ) {
    errors.push("cooldown must be from 0 to 86400 seconds");
  }
  if (record.mode === "regex") {
    try {
      compileSafeRegex(record.trigger, record.flags?.caseSensitive);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (
    wouldResponseLoop(
      record.trigger,
      record.mode,
      record.responseScript,
      record.flags?.caseSensitive,
    )
  ) {
    errors.push("response would match its own trigger and create a loop");
  }
  return errors;
}

export function parseResponderDefinition(input: string): Readonly<{
  trigger: string;
  responseScript: string;
  flags: ResponderFlags;
  mode: ResponderMatchMode;
}> {
  const separator = input.indexOf(",");
  if (separator < 1 || separator === input.length - 1) {
    throw new Error('Responder syntax is "<trigger>, <response> [flags]".');
  }
  const trigger = input.slice(0, separator).trim();
  const responseTokens = input
    .slice(separator + 1)
    .trim()
    .match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/gu);
  if (!responseTokens || responseTokens.length === 0) {
    throw new Error("A responder response is required.");
  }

  let mode: ResponderMatchMode = "word";
  const flags: {
    strict?: boolean;
    reply?: boolean;
    deleteTrigger?: boolean;
    selfDestructSeconds?: number;
    cooldownSeconds?: number;
    caseSensitive?: boolean;
    directMessage?: boolean;
  } = {};
  const responseParts: string[] = [];
  for (let index = 0; index < responseTokens.length; index += 1) {
    const token = responseTokens[index] ?? "";
    if (token === "--strict") flags.strict = true;
    else if (token === "--reply") flags.reply = true;
    else if (token === "--delete") flags.deleteTrigger = true;
    else if (token === "--case") flags.caseSensitive = true;
    else if (token === "--dm") flags.directMessage = true;
    else if (token === "--mode" || token === "--cooldown" || token === "--self-destruct") {
      const value = responseTokens[index + 1];
      if (value === undefined) throw new Error(`${token} needs a value.`);
      index += 1;
      if (token === "--mode") {
        if (!RESPONDER_MATCH_MODES.includes(value as ResponderMatchMode)) {
          throw new Error(`Unknown responder mode "${value}".`);
        }
        mode = value as ResponderMatchMode;
      } else {
        const seconds = Number(value);
        if (!Number.isInteger(seconds) || seconds < 0) {
          throw new Error(`${token} expects a non-negative integer.`);
        }
        if (token === "--cooldown") flags.cooldownSeconds = seconds;
        else flags.selfDestructSeconds = seconds;
      }
    } else if (token.startsWith("--")) {
      throw new Error(`Unknown responder flag "${token}".`);
    } else {
      responseParts.push(stripMatchingQuotes(token));
    }
  }

  if (flags.strict) mode = "exact";
  const responseScript = responseParts.join(" ").trim();
  if (responseScript.length === 0) throw new Error("A responder response is required.");
  return { trigger, responseScript, flags, mode };
}

export function planReactionEmojis(
  triggers: readonly AutoReactionRecord[],
  message: IncomingMessage,
): readonly string[] {
  if (message.authorIsBot || message.webhookId !== undefined) return [];
  const content = message.content.toLocaleLowerCase();
  const emoji: string[] = [];
  for (const trigger of triggers) {
    if (trigger.paused || (trigger.channelId && trigger.channelId !== message.channelId)) continue;
    const eventMatch =
      (trigger.event === "images" && message.hasImage === true) ||
      (trigger.event === "spoilers" && message.hasSpoiler === true) ||
      (trigger.event === "emojis" && message.hasEmoji === true) ||
      (trigger.event === "stickers" && message.hasSticker === true);
    const keywordMatch =
      trigger.keyword !== undefined && content.includes(trigger.keyword.toLocaleLowerCase());
    if (!eventMatch && !keywordMatch) continue;
    for (const item of trigger.emoji.slice(0, 15)) {
      if (!emoji.includes(item)) emoji.push(item);
      if (emoji.length === 20) return emoji;
    }
  }
  return emoji;
}

export function applyResponderLimit<T extends { paused?: boolean }>(
  responders: readonly T[],
  maximum: number,
): readonly T[] {
  if (!Number.isInteger(maximum) || maximum < 0) throw new Error("Limit must be non-negative.");
  return responders.map((responder, index) =>
    index < maximum ? { ...responder, paused: false } : { ...responder, paused: true },
  );
}

function assertResponder(responder: ResponderRecord): void {
  const errors = validateResponder(responder);
  if (errors.length > 0)
    throw new Error(`Invalid responder "${responder.id}": ${errors.join("; ")}`);
}

function compareResponders(left: ResponderRecord, right: ResponderRecord): number {
  const leftMode = left.flags?.strict ? "exact" : left.mode;
  const rightMode = right.flags?.strict ? "exact" : right.mode;
  return (
    MODE_PRIORITY[leftMode] - MODE_PRIORITY[rightMode] || right.trigger.length - left.trigger.length
  );
}

function matchResponder(
  responder: ResponderRecord,
  content: string,
  regex: RegExp | undefined,
): string | undefined {
  if (responder.mode === "regex") return regex?.exec(content)?.[0];
  const caseSensitive = responder.flags?.caseSensitive === true;
  const haystack = caseSensitive ? content : content.toLocaleLowerCase();
  const needle = caseSensitive ? responder.trigger : responder.trigger.toLocaleLowerCase();
  const mode = responder.flags?.strict ? "exact" : responder.mode;
  if (mode === "exact") return haystack === needle ? content : undefined;
  if (mode === "starts") {
    return haystack.startsWith(needle) ? content.slice(0, needle.length) : undefined;
  }
  if (mode === "ends") return haystack.endsWith(needle) ? content.slice(-needle.length) : undefined;
  const index = haystack.indexOf(needle);
  if (index < 0) return undefined;
  if (mode === "contains") return content.slice(index, index + needle.length);
  const before = index === 0 ? "" : (content[index - 1] ?? "");
  const after = content[index + needle.length] ?? "";
  if (
    (before === "" || !/[\p{L}\p{N}_]/u.test(before)) &&
    (after === "" || !/[\p{L}\p{N}_]/u.test(after))
  ) {
    return content.slice(index, index + needle.length);
  }
  return undefined;
}

function allowedForMessage(responder: ResponderRecord, message: IncomingMessage): boolean {
  if (
    responder.deniedChannelIds?.includes(message.channelId) ||
    (responder.allowedChannelIds &&
      responder.allowedChannelIds.length > 0 &&
      !responder.allowedChannelIds.includes(message.channelId))
  ) {
    return false;
  }
  const roles = new Set(message.authorRoleIds);
  if (responder.deniedRoleIds?.some((role) => roles.has(role))) return false;
  return (
    !responder.allowedRoleIds ||
    responder.allowedRoleIds.length === 0 ||
    responder.allowedRoleIds.some((role) => roles.has(role))
  );
}

function wouldResponseLoop(
  trigger: string,
  mode: ResponderMatchMode,
  script: string,
  caseSensitive = false,
): boolean {
  const record: ResponderRecord = {
    id: "loop-check",
    trigger,
    mode,
    responseScript: script,
    ...(caseSensitive ? { flags: { caseSensitive } } : {}),
  };
  const text = script
    .replace(/\{content:[^}]*\}/gu, "")
    .replace(/\{(?:embed|title|description|footer):/gu, "")
    .replaceAll("}", " ");
  const regex = mode === "regex" ? compileSafeRegex(trigger, caseSensitive) : undefined;
  return matchResponder(record, text, regex) !== undefined;
}

function stripMatchingQuotes(value: string): string {
  const first = value[0];
  return value.length >= 2 && first === value.at(-1) && (first === '"' || first === "'")
    ? value.slice(1, -1)
    : value;
}
