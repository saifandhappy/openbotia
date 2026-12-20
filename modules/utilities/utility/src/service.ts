import { parseDuration } from "@openbotia/core";

export interface Reminder {
  id: string;
  botId: string;
  guildId?: string;
  channelId?: string;
  ownerId: string;
  text: string;
  runAt: Date;
  repeatMs?: number;
  createdAt: Date;
  completedAt?: Date;
}

export interface WatchedThread {
  botId: string;
  guildId: string;
  threadId: string;
  creatorId: string;
  watchedAt: Date;
}

export interface UtilityRepository {
  saveReminder(reminder: Reminder): Promise<void>;
  getReminder(botId: string, ownerId: string, id: string): Promise<Reminder | undefined>;
  listReminders(botId: string, ownerId: string): Promise<readonly Reminder[]>;
  deleteReminder(botId: string, ownerId: string, id: string): Promise<boolean>;
  clearReminders(botId: string, ownerId: string): Promise<number>;
  timezone(botId: string, userId: string): Promise<string | undefined>;
  setTimezone(botId: string, userId: string, timezone: string): Promise<void>;
  watchThread(record: WatchedThread): Promise<void>;
  unwatchThread(botId: string, guildId: string, threadId: string): Promise<void>;
  watchedThreads(botId: string, guildId: string): Promise<readonly WatchedThread[]>;
  isThreadWatched(botId: string, guildId: string, threadId: string): Promise<boolean>;
}

export interface UtilityScheduler {
  schedule(
    id: string,
    runAt: Date,
    payload: { botId: string; ownerId: string; reminderId: string },
  ): Promise<void>;
}

export interface UtilityGateway {
  deliverReminder(reminder: Reminder): Promise<void>;
  uploadEmoji?(guildId: string, source: EmojiSource): Promise<{ id: string; name: string }>;
  setThreadArchived?(guildId: string, threadId: string, archived: boolean): Promise<void>;
  renameThread?(guildId: string, threadId: string, name: string): Promise<void>;
}

export interface EmojiSource {
  name: string;
  url: string;
  bytes: number;
  contentType: "image/png" | "image/gif" | "image/webp" | "image/jpeg";
}

export function validateTimezone(timezone: string): string {
  const normalized = timezone.trim();
  try {
    new Intl.DateTimeFormat("en", { timeZone: normalized }).format(new Date());
    return normalized;
  } catch {
    throw new Error(`"${timezone}" is not a valid IANA timezone.`);
  }
}

export function parseReminderWhen(
  value: string,
  now: Date,
  timezone = "UTC",
  maximumDurationMs = 10 * 365 * 24 * 60 * 60 * 1_000,
): Date {
  const trimmed = value.trim();
  let runAt: Date | undefined;
  if (/^\d+(?:\.\d+)?\s*[wdhms](?:\s*\d+(?:\.\d+)?\s*[wdhms])*$/iu.test(trimmed)) {
    runAt = new Date(now.getTime() + parseDuration(trimmed));
  } else if (/(?:Z|[+-]\d{2}:\d{2})$/u.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) runAt = parsed;
  } else {
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/u);
    if (match) {
      const parts = {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
        hour: Number(match[4]),
        minute: Number(match[5]),
        second: Number(match[6] ?? 0),
      };
      const zone = validateTimezone(timezone);
      const tentative = Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
      );
      const offset = timezoneOffsetMilliseconds(tentative, zone);
      runAt = new Date(tentative - offset);
    }
  }
  if (!runAt || Number.isNaN(runAt.getTime())) {
    throw new Error(
      "Use a duration such as 1d12h or an ISO date with a timezone (for example 2027-01-01T10:00Z).",
    );
  }
  const difference = runAt.getTime() - now.getTime();
  if (difference <= 0) throw new Error("The reminder time must be in the future.");
  if (difference > maximumDurationMs) {
    throw new Error("The reminder time exceeds the configured maximum duration.");
  }
  return runAt;
}

function timezoneOffsetMilliseconds(utc: number, timezone: string): number {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const values = Object.fromEntries(
    formatter
      .formatToParts(new Date(utc))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  const represented = Date.UTC(
    values["year"] ?? 0,
    (values["month"] ?? 1) - 1,
    values["day"] ?? 1,
    values["hour"] ?? 0,
    values["minute"] ?? 0,
    values["second"] ?? 0,
  );
  return represented - utc;
}

export function validateEmojiSource(source: EmojiSource): EmojiSource {
  if (!/^[a-z0-9_]{2,32}$/iu.test(source.name)) {
    throw new Error("Emoji names must contain 2-32 letters, numbers or underscores.");
  }
  const url = new URL(source.url);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Emoji images must use an unauthenticated HTTPS URL.");
  }
  if (!["image/png", "image/gif", "image/webp", "image/jpeg"].includes(source.contentType)) {
    throw new Error("Unsupported emoji image content type.");
  }
  if (!Number.isSafeInteger(source.bytes) || source.bytes < 1 || source.bytes > 8 * 1024 * 1024) {
    throw new Error("Emoji images must be between 1 byte and 8 MiB.");
  }
  return source;
}

export function characterInfo(
  value: string,
  maximum = 2_000,
): readonly {
  character: string;
  codePoint: string;
  name: string;
}[] {
  if (value.length === 0 || value.length > maximum) {
    throw new Error(`Character information accepts 1-${maximum} UTF-16 code units.`);
  }
  return [...value].slice(0, 100).map((character) => {
    const codePoint = character.codePointAt(0);
    return {
      character,
      codePoint: `U+${(codePoint ?? 0).toString(16).toUpperCase().padStart(4, "0")}`,
      name: character === "\n" ? "LINE FEED" : "Unicode character",
    };
  });
}

export function safeCalculate(source: string): number {
  if (source.length === 0 || source.length > 256) {
    throw new Error("Calculator expressions must contain 1-256 characters.");
  }
  const tokens = tokenize(source);
  if (tokens.length > 64) throw new Error("Calculator expression has too many tokens.");
  let cursor = 0;

  const primary = (): number => {
    const token = tokens[cursor++];
    if (!token) throw new Error("Incomplete calculator expression.");
    if (token.kind === "number") return Number(token.value);
    if (token.kind === "lparen") {
      const value = additive();
      if (tokens[cursor++]?.kind !== "rparen") {
        throw new Error("Missing closing parenthesis.");
      }
      return value;
    }
    if (token.kind === "minus") return -primary();
    if (token.kind === "plus") return primary();
    throw new Error(`Unexpected calculator token "${token.value}".`);
  };
  const power = (): number => {
    const base = primary();
    if (tokens[cursor]?.kind === "power") {
      cursor += 1;
      const exponent = power();
      if (Math.abs(exponent) > 100) throw new Error("Calculator exponent is limited to 100.");
      return Math.pow(base, exponent);
    }
    return base;
  };
  const multiplicative = (): number => {
    let value = power();
    while (tokens[cursor]?.kind === "multiply" || tokens[cursor]?.kind === "divide") {
      const operation = tokens[cursor++]?.kind;
      const next = power();
      if (operation === "divide" && next === 0) throw new Error("Division by zero.");
      value = operation === "multiply" ? value * next : value / next;
    }
    return finite(value);
  };
  const additive = (): number => {
    let value = multiplicative();
    while (tokens[cursor]?.kind === "plus" || tokens[cursor]?.kind === "minus") {
      const operation = tokens[cursor++]?.kind;
      const next = multiplicative();
      value = operation === "plus" ? value + next : value - next;
    }
    return finite(value);
  };
  const result = additive();
  if (cursor !== tokens.length) throw new Error("Unexpected trailing calculator input.");
  return finite(result);
}

type CalculatorTokenKind =
  "number" | "plus" | "minus" | "multiply" | "divide" | "power" | "lparen" | "rparen";
interface CalculatorToken {
  kind: CalculatorTokenKind;
  value: string;
}

function tokenize(source: string): readonly CalculatorToken[] {
  const tokens: CalculatorToken[] = [];
  let cursor = 0;
  while (cursor < source.length) {
    const character = source[cursor] ?? "";
    if (/\s/u.test(character)) {
      cursor += 1;
      continue;
    }
    const number = source.slice(cursor).match(/^(?:\d+\.\d*|\.\d+|\d+)(?:e[+-]?\d+)?/iu);
    if (number) {
      tokens.push({ kind: "number", value: number[0] });
      cursor += number[0].length;
      continue;
    }
    const kinds: Readonly<Record<string, CalculatorTokenKind>> = {
      "+": "plus",
      "-": "minus",
      "*": "multiply",
      "/": "divide",
      "(": "lparen",
      ")": "rparen",
    };
    if (source.slice(cursor, cursor + 2) === "**") {
      tokens.push({ kind: "power", value: "**" });
      cursor += 2;
    } else if (kinds[character]) {
      tokens.push({ kind: kinds[character], value: character });
      cursor += 1;
    } else {
      throw new Error(`Calculator does not allow "${character}".`);
    }
  }
  return tokens;
}

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new Error("Calculator result is not finite.");
  return value;
}

export class UtilityService {
  private readonly repository: UtilityRepository;
  private readonly gateway: UtilityGateway;
  private readonly scheduler: UtilityScheduler | undefined;
  private readonly now: () => Date;
  private readonly maximumReminders: number;

  constructor(
    repository: UtilityRepository,
    gateway: UtilityGateway,
    scheduler?: UtilityScheduler,
    now: () => Date = () => new Date(),
    maximumReminders = 100,
  ) {
    this.repository = repository;
    this.gateway = gateway;
    this.scheduler = scheduler;
    this.now = now;
    this.maximumReminders = maximumReminders;
  }

  async createReminder(input: {
    botId: string;
    guildId?: string;
    channelId?: string;
    ownerId: string;
    when: string;
    text: string;
    repeatMs?: number;
  }): Promise<Reminder> {
    if (input.text.trim().length === 0 || input.text.length > 1_000) {
      throw new Error("Reminder text must contain 1-1,000 characters.");
    }
    const active = (await this.repository.listReminders(input.botId, input.ownerId)).filter(
      (reminder) => !reminder.completedAt,
    );
    if (active.length >= this.maximumReminders) {
      throw new Error(`You may keep at most ${this.maximumReminders} active reminders.`);
    }
    if (!this.scheduler) {
      throw new Error(
        "Reminders are unavailable because no persistent job scheduler is configured.",
      );
    }
    const timezone = (await this.repository.timezone(input.botId, input.ownerId)) ?? "UTC";
    const reminder: Reminder = {
      id: crypto.randomUUID(),
      botId: input.botId,
      ...(input.guildId ? { guildId: input.guildId } : {}),
      ...(input.channelId ? { channelId: input.channelId } : {}),
      ownerId: input.ownerId,
      text: input.text.trim(),
      runAt: parseReminderWhen(input.when, this.now(), timezone),
      ...(input.repeatMs !== undefined ? { repeatMs: input.repeatMs } : {}),
      createdAt: this.now(),
    };
    await this.repository.saveReminder(reminder);
    await this.scheduler.schedule(`reminder:${reminder.id}`, reminder.runAt, {
      botId: reminder.botId,
      ownerId: reminder.ownerId,
      reminderId: reminder.id,
    });
    return structuredClone(reminder);
  }

  async deliver(
    botId: string,
    ownerId: string,
    reminderId: string,
  ): Promise<"delivered" | "missing" | "completed"> {
    const reminder = await this.repository.getReminder(botId, ownerId, reminderId);
    if (!reminder) return "missing";
    if (reminder.completedAt) return "completed";
    await this.gateway.deliverReminder(reminder);
    if (reminder.repeatMs) {
      const next = { ...reminder, runAt: new Date(this.now().getTime() + reminder.repeatMs) };
      if (!this.scheduler) {
        throw new Error("A repeating reminder was delivered but cannot be rescheduled.");
      }
      await this.repository.saveReminder(next);
      await this.scheduler.schedule(`reminder:${next.id}:${next.runAt.getTime()}`, next.runAt, {
        botId,
        ownerId,
        reminderId,
      });
    } else {
      await this.repository.saveReminder({ ...reminder, completedAt: this.now() });
    }
    return "delivered";
  }

  listReminders(botId: string, ownerId: string) {
    return this.repository.listReminders(botId, ownerId);
  }

  removeReminder(botId: string, ownerId: string, id: string) {
    return this.repository.deleteReminder(botId, ownerId, id);
  }

  async setTimezone(botId: string, userId: string, timezone: string): Promise<string> {
    const value = validateTimezone(timezone);
    await this.repository.setTimezone(botId, userId, value);
    return value;
  }

  async watchThread(botId: string, guildId: string, thread: WatchedThread): Promise<void> {
    const watched = await this.repository.watchedThreads(botId, guildId);
    if (!watched.some((entry) => entry.threadId === thread.threadId) && watched.length >= 100) {
      throw new Error("This server may watch at most 100 threads.");
    }
    await this.repository.watchThread(thread);
  }

  async unwatchThread(botId: string, guildId: string, threadId: string): Promise<void> {
    await this.repository.unwatchThread(botId, guildId, threadId);
  }

  watchedThreads(botId: string, guildId: string) {
    return this.repository.watchedThreads(botId, guildId);
  }

  async onThreadArchived(botId: string, guildId: string, threadId: string): Promise<boolean> {
    if (!(await this.repository.isThreadWatched(botId, guildId, threadId))) return false;
    if (!this.gateway.setThreadArchived) {
      throw new Error(
        "Thread watch is unavailable because the Discord thread adapter is not configured.",
      );
    }
    await this.gateway.setThreadArchived(guildId, threadId, false);
    return true;
  }

  async addEmoji(guildId: string, source: EmojiSource): Promise<{ id: string; name: string }> {
    if (!this.gateway.uploadEmoji) {
      throw new Error(
        "Emoji upload is unavailable because the hardened fetch/upload adapter is not configured.",
      );
    }
    return this.gateway.uploadEmoji(guildId, validateEmojiSource(source));
  }

  async renameOwnThread(
    guildId: string,
    threadId: string,
    name: string,
    actorId: string,
    creatorId: string,
    canManageThreads: boolean,
  ): Promise<void> {
    if (!canManageThreads && actorId !== creatorId) {
      throw new Error("Only the thread creator or a member with Manage Threads may rename it.");
    }
    const normalized = name.trim();
    if (normalized.length === 0 || normalized.length > 100) {
      throw new Error("Thread names must contain 1-100 characters.");
    }
    if (!this.gateway.renameThread) {
      throw new Error(
        "Thread rename is unavailable because no Discord thread adapter is configured.",
      );
    }
    await this.gateway.renameThread(guildId, threadId, normalized);
  }
}

export class MemoryUtilityRepository implements UtilityRepository {
  private readonly reminders = new Map<string, Reminder>();
  private readonly zones = new Map<string, string>();
  private readonly threads = new Map<string, WatchedThread>();

  async saveReminder(reminder: Reminder): Promise<void> {
    this.reminders.set(
      `${reminder.botId}:${reminder.ownerId}:${reminder.id}`,
      structuredClone(reminder),
    );
  }

  async getReminder(botId: string, ownerId: string, id: string): Promise<Reminder | undefined> {
    const value = this.reminders.get(`${botId}:${ownerId}:${id}`);
    return value ? structuredClone(value) : undefined;
  }

  async listReminders(botId: string, ownerId: string): Promise<readonly Reminder[]> {
    return structuredClone(
      [...this.reminders.values()].filter(
        (reminder) => reminder.botId === botId && reminder.ownerId === ownerId,
      ),
    );
  }

  async deleteReminder(botId: string, ownerId: string, id: string): Promise<boolean> {
    return this.reminders.delete(`${botId}:${ownerId}:${id}`);
  }

  async clearReminders(botId: string, ownerId: string): Promise<number> {
    let count = 0;
    for (const key of this.reminders.keys()) {
      if (key.startsWith(`${botId}:${ownerId}:`)) {
        this.reminders.delete(key);
        count += 1;
      }
    }
    return count;
  }

  async timezone(botId: string, userId: string): Promise<string | undefined> {
    return this.zones.get(`${botId}:${userId}`);
  }

  async setTimezone(botId: string, userId: string, timezone: string): Promise<void> {
    this.zones.set(`${botId}:${userId}`, timezone);
  }

  async watchThread(record: WatchedThread): Promise<void> {
    this.threads.set(
      `${record.botId}:${record.guildId}:${record.threadId}`,
      structuredClone(record),
    );
  }

  async unwatchThread(botId: string, guildId: string, threadId: string): Promise<void> {
    this.threads.delete(`${botId}:${guildId}:${threadId}`);
  }

  async watchedThreads(botId: string, guildId: string): Promise<readonly WatchedThread[]> {
    return structuredClone(
      [...this.threads.values()].filter(
        (thread) => thread.botId === botId && thread.guildId === guildId,
      ),
    );
  }

  async isThreadWatched(botId: string, guildId: string, threadId: string): Promise<boolean> {
    return this.threads.has(`${botId}:${guildId}:${threadId}`);
  }
}
