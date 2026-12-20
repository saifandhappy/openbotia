export type CalendarRule =
  | Readonly<{ kind: "daily"; hour: number; minute: number }>
  | Readonly<{ kind: "weekly"; weekday: number; hour: number; minute: number }>
  | Readonly<{ kind: "monthly"; day: number; hour: number; minute: number }>;

export interface TimerRecord {
  readonly id: string;
  readonly intervalMs: number;
  readonly nextRunAt: number;
  readonly activityRequired: number;
  readonly activitySincePost?: number;
  readonly state: "active" | "paused" | "running" | "failed";
  readonly deletePrevious: boolean;
  readonly previousPostId?: string;
  readonly failureCount?: number;
}

export type TimerRunDecision =
  | Readonly<{ kind: "not_due"; nextRunAt: number }>
  | Readonly<{ kind: "skipped"; reason: "paused" | "quiet" | "invalid_revision" }>
  | Readonly<{
      kind: "run";
      timerId: string;
      revision: number;
      deleteMessageId?: string;
      stableJobId: string;
    }>;

export interface ScheduledPostRecord {
  readonly id: string;
  readonly nextRunAt: number;
  readonly state:
    "pending" | "running" | "completed" | "missed" | "cancelled" | "failed" | "paused";
  readonly repeatRule?: CalendarRule;
  readonly timezone?: string;
  readonly failureCount?: number;
}

export type ScheduledRunDecision =
  | Readonly<{ kind: "none"; reason: "not_due" | "terminal" | "paused" }>
  | Readonly<{ kind: "run"; lateByMs: number; stableJobId: string }>
  | Readonly<{ kind: "missed"; lateByMs: number; nextRunAt?: number }>;

export class TimerStateMachine {
  #record: TimerRecord;
  #revision = 0;

  constructor(record: TimerRecord) {
    this.#record = validateTimer(record);
  }

  get state(): TimerRecord {
    return structuredClone(this.#record);
  }

  recordActivity(count = 1): TimerRecord {
    if (!Number.isInteger(count) || count <= 0) throw new Error("Activity count must be positive.");
    if (this.#record.state === "active" || this.#record.state === "running") {
      this.#record = {
        ...this.#record,
        activitySincePost: (this.#record.activitySincePost ?? 0) + count,
      };
    }
    return this.state;
  }

  claim(now: number): TimerRunDecision {
    if (this.#record.state === "paused") return { kind: "skipped", reason: "paused" };
    if (this.#record.state !== "active") return { kind: "skipped", reason: "invalid_revision" };
    if (now < this.#record.nextRunAt) {
      return { kind: "not_due", nextRunAt: this.#record.nextRunAt };
    }
    if ((this.#record.activitySincePost ?? 0) < this.#record.activityRequired) {
      this.advanceNextRun(now);
      return { kind: "skipped", reason: "quiet" };
    }
    this.#revision += 1;
    this.#record = { ...this.#record, state: "running" };
    return {
      kind: "run",
      timerId: this.#record.id,
      revision: this.#revision,
      ...(this.#record.deletePrevious && this.#record.previousPostId !== undefined
        ? { deleteMessageId: this.#record.previousPostId }
        : {}),
      stableJobId: `timer:${this.#record.id}:${this.#record.nextRunAt}`,
    };
  }

  complete(revision: number, postedMessageId: string, now: number): TimerRecord {
    this.assertRunningRevision(revision);
    this.#record = {
      ...this.#record,
      state: "active",
      activitySincePost: 0,
      failureCount: 0,
      ...(this.#record.deletePrevious ? { previousPostId: postedMessageId } : {}),
    };
    this.advanceNextRun(now);
    return this.state;
  }

  fail(revision: number, nextRetryAt: number): TimerRecord {
    this.assertRunningRevision(revision);
    const failures = (this.#record.failureCount ?? 0) + 1;
    this.#record = {
      ...this.#record,
      state: failures >= 3 ? "failed" : "active",
      failureCount: failures,
      nextRunAt: nextRetryAt,
    };
    return this.state;
  }

  pause(): void {
    if (this.#record.state === "running") throw new Error("A running timer cannot be paused.");
    this.#record = { ...this.#record, state: "paused" };
  }

  resume(now: number): void {
    if (this.#record.state === "running") throw new Error("A running timer cannot be resumed.");
    this.#record = {
      ...this.#record,
      state: "active",
      nextRunAt: Math.max(now, this.#record.nextRunAt),
      failureCount: 0,
    };
  }

  private assertRunningRevision(revision: number): void {
    if (this.#record.state !== "running" || revision !== this.#revision) {
      throw new Error("Only the current timer run may update its result.");
    }
  }

  private advanceNextRun(now: number): void {
    const intervals = Math.max(
      1,
      Math.floor((now - this.#record.nextRunAt) / this.#record.intervalMs) + 1,
    );
    this.#record = {
      ...this.#record,
      nextRunAt: this.#record.nextRunAt + intervals * this.#record.intervalMs,
    };
  }
}

export class ScheduledPostStateMachine {
  #record: ScheduledPostRecord;

  constructor(record: ScheduledPostRecord) {
    validateTime(record.nextRunAt, "nextRunAt");
    this.#record = structuredClone(record);
    if (record.timezone) assertTimeZone(record.timezone);
  }

  get state(): ScheduledPostRecord {
    return structuredClone(this.#record);
  }

  claim(now: number, maximumLatenessMs: number): ScheduledRunDecision {
    if (!Number.isSafeInteger(maximumLatenessMs) || maximumLatenessMs < 0) {
      throw new Error("Maximum schedule lateness must be a non-negative integer.");
    }
    if (
      this.#record.state === "completed" ||
      this.#record.state === "cancelled" ||
      this.#record.state === "missed"
    ) {
      return { kind: "none", reason: "terminal" };
    }
    if (this.#record.state === "paused") return { kind: "none", reason: "paused" };
    if (this.#record.state !== "pending") return { kind: "none", reason: "not_due" };
    if (now < this.#record.nextRunAt) return { kind: "none", reason: "not_due" };
    const lateByMs = now - this.#record.nextRunAt;
    if (lateByMs > maximumLatenessMs) {
      const next = nextAfter(this.#record, now);
      this.#record = {
        ...this.#record,
        state: next === undefined ? "missed" : "pending",
        ...(next !== undefined ? { nextRunAt: next } : {}),
      };
      return {
        kind: "missed",
        lateByMs,
        ...(next !== undefined ? { nextRunAt: next } : {}),
      };
    }
    this.#record = { ...this.#record, state: "running" };
    return {
      kind: "run",
      lateByMs,
      stableJobId: `scheduled-post:${this.#record.id}:${this.#record.nextRunAt}`,
    };
  }

  complete(now: number): ScheduledPostRecord {
    if (this.#record.state !== "running") throw new Error("Only a running post may complete.");
    const next = nextAfter(this.#record, now);
    this.#record = {
      ...this.#record,
      state: next === undefined ? "completed" : "pending",
      ...(next !== undefined ? { nextRunAt: next } : {}),
      failureCount: 0,
    };
    return this.state;
  }

  fail(nextRetryAt?: number): ScheduledPostRecord {
    if (this.#record.state !== "running") throw new Error("Only a running post may fail.");
    const failures = (this.#record.failureCount ?? 0) + 1;
    this.#record = {
      ...this.#record,
      state: failures >= 3 ? "failed" : "pending",
      failureCount: failures,
      ...(nextRetryAt !== undefined ? { nextRunAt: nextRetryAt } : {}),
    };
    return this.state;
  }

  cancel(): void {
    if (this.#record.state === "running") throw new Error("A running post cannot be cancelled.");
    this.#record = { ...this.#record, state: "cancelled" };
  }
}

export function parseCalendarRule(source: string): CalendarRule {
  const normalized = source.trim().toLocaleLowerCase().replace(/\s+/gu, " ");
  const daily = /^(?:every day|daily) at (\d{1,2}):(\d{2})$/u.exec(normalized);
  if (daily) return timePart("daily", Number(daily[1]), Number(daily[2]), {});

  const weekly =
    /^(?:every\s+)?(?:week\s+)?(?:on\s+)?(monday|mon|tuesday|tue|wednesday|wed|thursday|thu|friday|fri|saturday|sat|sunday|sun) at (\d{1,2}):(\d{2})$/u.exec(
      normalized,
    );
  if (weekly) {
    return timePart("weekly", Number(weekly[2]), Number(weekly[3]), {
      weekday: WEEKDAYS[weekly[1] as keyof typeof WEEKDAYS],
    });
  }

  const monthly = /^(?:every month|monthly) on (?:day )?(\d{1,2}) at (\d{1,2}):(\d{2})$/u.exec(
    normalized,
  );
  if (monthly) {
    const day = Number(monthly[1]);
    if (!Number.isInteger(day) || day < 1 || day > 31)
      throw new Error("Month day is from 1 to 31.");
    return timePart("monthly", Number(monthly[2]), Number(monthly[3]), { day });
  }
  throw new Error(
    'Calendar rule examples: "daily at 09:00", "every Monday at 09:00", or "monthly on day 5 at 12:00".',
  );
}

export function nextCalendarOccurrence(rule: CalendarRule, after: Date, timezone: string): Date {
  assertTimeZone(timezone);
  if (!Number.isFinite(after.getTime())) throw new Error("The start date is invalid.");
  const local = zonedParts(after, timezone);
  const startDate = Date.UTC(local.year, local.month - 1, local.day);

  if (rule.kind === "daily") {
    for (let offset = 0; offset < 4; offset += 1) {
      const date = addUtcDays(startDate, offset);
      const candidate = zonedDateTimeToUtc(dateParts(date), rule.hour, rule.minute, timezone);
      if (candidate.getTime() > after.getTime()) return candidate;
    }
  } else if (rule.kind === "weekly") {
    for (let offset = 0; offset < 15; offset += 1) {
      const date = addUtcDays(startDate, offset);
      if (new Date(date).getUTCDay() !== rule.weekday) continue;
      const candidate = zonedDateTimeToUtc(dateParts(date), rule.hour, rule.minute, timezone);
      if (candidate.getTime() > after.getTime()) return candidate;
    }
  } else {
    const base = new Date(startDate);
    for (let monthOffset = 0; monthOffset < 14; monthOffset += 1) {
      const year = base.getUTCFullYear();
      const month = base.getUTCMonth() + monthOffset;
      const finalDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      if (rule.day > finalDay) continue;
      const candidateDate = Date.UTC(year, month, rule.day);
      const candidate = zonedDateTimeToUtc(
        dateParts(candidateDate),
        rule.hour,
        rule.minute,
        timezone,
      );
      if (candidate.getTime() > after.getTime()) return candidate;
    }
  }
  throw new Error("Could not find the next valid calendar occurrence.");
}

export function parseOneOffTime(value: string, timezone: string, now = Date.now()): number {
  assertTimeZone(timezone);
  const trimmed = value.trim();
  const instant = Date.parse(trimmed);
  if (/[zZ]|[+-]\d{2}:\d{2}$/u.test(trimmed) && Number.isFinite(instant)) {
    if (instant <= now) throw new Error("Scheduled time must be in the future.");
    return instant;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/u.exec(trimmed);
  if (!match) throw new Error('Use an ISO time or "YYYY-MM-DD HH:mm".');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  assertCivilDate(year, month, day);
  const parsed = zonedDateTimeToUtc(
    { year, month, day },
    Number(match[4]),
    Number(match[5]),
    timezone,
  ).getTime();
  if (parsed <= now) throw new Error("Scheduled time must be in the future.");
  return parsed;
}

export function stableJitterMs(id: string, maximum = 5_000): number {
  if (!Number.isInteger(maximum) || maximum < 0) throw new Error("Jitter maximum is invalid.");
  let hash = 2_166_136_261;
  for (const character of id) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0) % (maximum + 1);
}

export function parseTimerInterval(
  source: string,
  minimumMs = 60_000,
  maximumMs = 30 * 86_400_000,
): number {
  const units = {
    w: 7 * 86_400_000,
    d: 86_400_000,
    h: 3_600_000,
    m: 60_000,
    s: 1_000,
  } as const;
  const normalized = source.trim().toLocaleLowerCase();
  let cursor = 0;
  let total = 0;
  const pattern = /(\d+(?:\.\d+)?)\s*([wdhms])/gy;
  while (cursor < normalized.length) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(normalized);
    if (!match) throw new Error(`Invalid timer interval "${source}".`);
    total += Number(match[1]) * units[match[2] as keyof typeof units];
    cursor = pattern.lastIndex;
  }
  if (!Number.isSafeInteger(total) || total < minimumMs || total > maximumMs) {
    throw new Error(`Timer interval must be from ${minimumMs} to ${maximumMs} milliseconds.`);
  }
  return total;
}

const WEEKDAYS = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
} as const;

function timePart(
  kind: "daily",
  hour: number,
  minute: number,
  extra: Record<string, never>,
): CalendarRule;
function timePart(
  kind: "weekly",
  hour: number,
  minute: number,
  extra: Readonly<{ weekday: number }>,
): CalendarRule;
function timePart(
  kind: "monthly",
  hour: number,
  minute: number,
  extra: Readonly<{ day: number }>,
): CalendarRule;
function timePart(
  kind: CalendarRule["kind"],
  hour: number,
  minute: number,
  extra: Readonly<Record<string, number>>,
): CalendarRule {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error("Hour is from 0 to 23.");
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error("Minute is from 0 to 59.");
  }
  if (kind === "daily") return { kind, hour, minute };
  if (kind === "weekly") return { kind, hour, minute, weekday: extra["weekday"] ?? -1 };
  return { kind, hour, minute, day: extra["day"] ?? -1 };
}

function validateTimer(record: TimerRecord): TimerRecord {
  if (record.id.length === 0) throw new Error("Timer id is required.");
  if (!Number.isInteger(record.intervalMs) || record.intervalMs <= 0) {
    throw new Error("Timer interval must be positive.");
  }
  if (!Number.isInteger(record.activityRequired) || record.activityRequired < 0) {
    throw new Error("Timer activity requirement is non-negative.");
  }
  validateTime(record.nextRunAt, "nextRunAt");
  return structuredClone(record);
}

function nextAfter(record: ScheduledPostRecord, after = record.nextRunAt): number | undefined {
  if (!record.repeatRule) return undefined;
  const timezone = record.timezone ?? "UTC";
  return nextCalendarOccurrence(record.repeatRule, new Date(after), timezone).getTime();
}

function validateTime(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || Math.abs(value) > 8.64e15) {
    throw new Error(`${label} is not a valid timestamp.`);
  }
}

function assertTimeZone(timezone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
  } catch {
    throw new Error(`Unknown timezone "${timezone}".`);
  }
}

interface CivilDate {
  year: number;
  month: number;
  day: number;
}

interface ZonedParts extends CivilDate {
  hour: number;
  minute: number;
  second: number;
}

function zonedParts(date: Date, timezone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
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
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return {
    year: Number(values["year"]),
    month: Number(values["month"]),
    day: Number(values["day"]),
    hour: Number(values["hour"]),
    minute: Number(values["minute"]),
    second: Number(values["second"]),
  };
}

function zonedDateTimeToUtc(date: CivilDate, hour: number, minute: number, timezone: string): Date {
  assertCivilDate(date.year, date.month, date.day);
  if (
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59
  ) {
    throw new Error("Calendar time is invalid.");
  }
  const target = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
  let candidate = target;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const observed = zonedParts(new Date(candidate), timezone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
    );
    const correction = target - observedAsUtc;
    if (correction === 0) return new Date(candidate);
    candidate += correction;
  }
  throw new Error("That local time does not exist in the selected timezone.");
}

function assertCivilDate(year: number, month: number, day: number): void {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error("Calendar date is invalid.");
  }
}

function addUtcDays(timestamp: number, days: number): number {
  return timestamp + days * 86_400_000;
}

function dateParts(timestamp: number): CivilDate {
  const date = new Date(timestamp);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}
