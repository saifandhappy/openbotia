export type BasicCounterKind =
  | "members"
  | "humans"
  | "bots"
  | "boosts"
  | "boosters"
  | "online"
  | "voice"
  | "channels"
  | "roles"
  | "bans";

export type CounterType =
  | Readonly<{ kind: BasicCounterKind }>
  | Readonly<{ kind: "role"; roleId: string }>
  | Readonly<{ kind: "goal"; target: number; source: Exclude<CounterType, { kind: "goal" }> }>;

export interface CounterValues {
  readonly members?: number;
  readonly humans?: number;
  readonly bots?: number;
  readonly boosts?: number;
  readonly boosters?: number;
  readonly online?: number;
  readonly voice?: number;
  readonly channels?: number;
  readonly roles?: number;
  readonly bans?: number;
  readonly roleCounts?: Readonly<Record<string, number>>;
  readonly approximate?: boolean;
}

export type CounterValueResult =
  | Readonly<{ status: "ok"; value: number; approximate: boolean }>
  | Readonly<{ status: "unavailable"; reason: "online_worker" | "discord_api" | "role_cache" }>;

export interface CounterChannelRecord {
  readonly id: string;
  readonly channelId: string;
  readonly type: CounterType;
  readonly template: string;
  readonly updateIntervalMs: number;
  readonly lastValue?: number;
  readonly recentRenameTimes?: readonly number[];
  readonly lastRenameAt?: number;
}

export type CounterUpdateDecision =
  | Readonly<{ kind: "unchanged"; value: number }>
  | Readonly<{ kind: "wait"; readyAt: number; reason: "interval" | "discord_rate_limit" }>
  | Readonly<{ kind: "rename"; channelId: string; name: string; value: number }>;

const TEN_MINUTES = 600_000;
const MINIMUM_INTERVAL = 300_000;

export function parseCounterType(source: string): CounterType {
  const normalized = source.trim().toLocaleLowerCase().replace(/\s+/gu, " ");
  const basics = [
    "members",
    "humans",
    "bots",
    "boosts",
    "boosters",
    "online",
    "voice",
    "channels",
    "roles",
    "bans",
  ] as const;
  if ((basics as readonly string[]).includes(normalized)) {
    return { kind: normalized as BasicCounterKind };
  }
  const role = /^role\s+(\d{1,20})$/u.exec(normalized);
  if (role?.[1]) return { kind: "role", roleId: role[1] };
  const goal = /^goal\s+(.+)\s+(\d+)$/u.exec(normalized);
  if (goal?.[1] && goal[2]) {
    const target = Number(goal[2]);
    if (!Number.isSafeInteger(target) || target < 1)
      throw new Error("Goal target must be positive.");
    const sourceType = parseCounterType(goal[1]);
    if (sourceType.kind === "goal") throw new Error("Goals cannot wrap another goal.");
    return { kind: "goal", source: sourceType, target };
  }
  throw new Error(
    "Counter types are members, humans, bots, boosts, boosters, online, voice, channels, roles, bans, role <id>, or goal <type> <target>.",
  );
}

export function resolveCounterValue(type: CounterType, values: CounterValues): CounterValueResult {
  if (type.kind === "goal") return resolveCounterValue(type.source, values);
  if (type.kind === "role") {
    const value = values.roleCounts?.[type.roleId];
    return value === undefined
      ? { status: "unavailable", reason: "role_cache" }
      : { status: "ok", value: assertCount(value), approximate: values.approximate === true };
  }
  const value = values[type.kind];
  if (value === undefined) {
    return {
      status: "unavailable",
      reason: type.kind === "online" ? "online_worker" : "discord_api",
    };
  }
  return { status: "ok", value: assertCount(value), approximate: values.approximate === true };
}

export function planCounterUpdate(
  record: CounterChannelRecord,
  values: CounterValues,
  now: number,
): CounterUpdateDecision | CounterValueResult {
  validateCounter(record);
  const resolved = resolveCounterValue(record.type, values);
  if (resolved.status === "unavailable") return resolved;
  if (record.lastValue === resolved.value) {
    return { kind: "unchanged", value: resolved.value };
  }
  const intervalReady = (record.lastRenameAt ?? Number.NEGATIVE_INFINITY) + record.updateIntervalMs;
  if (now < intervalReady) return { kind: "wait", readyAt: intervalReady, reason: "interval" };
  const recent = (record.recentRenameTimes ?? []).filter((time) => time > now - TEN_MINUTES);
  if (recent.length >= 2) {
    return {
      kind: "wait",
      readyAt: Math.min(...recent) + TEN_MINUTES,
      reason: "discord_rate_limit",
    };
  }
  return {
    kind: "rename",
    channelId: record.channelId,
    name: formatCounterName(record.template, resolved.value, record.type),
    value: resolved.value,
  };
}

export function formatCounterName(template: string, count: number, type: CounterType): string {
  assertCount(count);
  const goal =
    type.kind === "goal"
      ? `${formatNumber(count)} / ${formatNumber(type.target)}`
      : formatNumber(count);
  const rendered = stripControlCharacters(
    template
      .replaceAll("{count:comma}", formatNumber(count))
      .replaceAll("{count:ordinal}", formatOrdinal(count))
      .replaceAll("{count}", String(count))
      .replaceAll("{goal}", goal)
      .replace(/@(everyone|here)/giu, "@\u200B$1"),
  )
    .replace(/\s+/gu, " ")
    .trim();
  if (rendered.length === 0 || rendered.length > 100) {
    throw new Error("Rendered counter channel names must contain 1 to 100 characters.");
  }
  return rendered;
}

export function formatOrdinal(value: number): string {
  const remainder100 = value % 100;
  const suffix =
    remainder100 >= 11 && remainder100 <= 13
      ? "th"
      : value % 10 === 1
        ? "st"
        : value % 10 === 2
          ? "nd"
          : value % 10 === 3
            ? "rd"
            : "th";
  return `${formatNumber(value)}${suffix}`;
}

export function recordCounterRename(
  record: CounterChannelRecord,
  value: number,
  now: number,
): CounterChannelRecord {
  const recent = (record.recentRenameTimes ?? []).filter((time) => time > now - TEN_MINUTES);
  return {
    ...record,
    lastValue: value,
    lastRenameAt: now,
    recentRenameTimes: [...recent, now],
  };
}

function validateCounter(record: CounterChannelRecord): void {
  if (!record.id || !record.channelId) throw new Error("Counter id and channel are required.");
  if (record.template.length === 0 || record.template.length > 200) {
    throw new Error("Counter templates must contain 1 to 200 characters.");
  }
  if (!Number.isInteger(record.updateIntervalMs) || record.updateIntervalMs < MINIMUM_INTERVAL) {
    throw new Error("Counter interval cannot be shorter than 5 minutes.");
  }
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

function assertCount(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error("Counter values must be non-negative integers.");
  return value;
}

function stripControlCharacters(value: string): string {
  return [...value]
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 32 || codePoint === 127 ? " " : character;
    })
    .join("");
}
