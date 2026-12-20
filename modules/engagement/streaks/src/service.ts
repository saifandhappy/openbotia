export interface StreakState {
  current: number;
  best: number;
  lastCountedDay?: string;
  recoverable?: {
    days: number;
    missedDay: string;
    expiresAt: Date;
  };
  restoresMonth: string;
  restoresUsed: number;
}

export interface StreakEvaluation {
  state: StreakState;
  reachedMilestones: readonly number[];
  ended: boolean;
}

export interface StreakPolicy {
  requiredMessages: number;
  timeZone: string;
  restoreWindowHours: number;
  restoresPerMonth: number;
  outageForgiven: boolean;
}

export interface StreakRole {
  days: number;
  roleId: string;
}
const DEFAULT_POLICY: StreakPolicy = {
  requiredMessages: 1,
  timeZone: "UTC",
  restoreWindowHours: 48,
  restoresPerMonth: 1,
  outageForgiven: false,
};

export function dayInTimeZone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const year = requiredPart(parts, "year");
  const month = requiredPart(parts, "month");
  const day = requiredPart(parts, "day");
  return `${year}-${month}-${day}`;
}

export function addUtcDays(day: string, amount: number): string {
  const date = Date.parse(`${day}T00:00:00.000Z`);
  if (Number.isNaN(date)) {
    throw new Error(`Invalid day: ${day}`);
  }
  return new Date(date + amount * 86_400_000).toISOString().slice(0, 10);
}

export function emptyStreakState(now = new Date(0), timeZone = "UTC"): StreakState {
  return {
    current: 0,
    best: 0,
    restoresMonth: dayInTimeZone(now, timeZone).slice(0, 7),
    restoresUsed: 0,
  };
}

export function evaluateStreakDay(
  previous: StreakState,
  input: { at: Date; messages: number; policy?: Partial<StreakPolicy> },
  milestones: readonly StreakRole[] = [],
): StreakEvaluation {
  const policy = { ...DEFAULT_POLICY, ...input.policy };
  const day = dayInTimeZone(input.at, policy.timeZone);
  const month = day.slice(0, 7);
  const state = normalizeRestores(previous, month);

  if (state.lastCountedDay === day) {
    return { state, reachedMilestones: [], ended: false };
  }

  const next = { ...state };
  const qualifies = input.messages >= policy.requiredMessages;
  const expectedDay = state.lastCountedDay ? addUtcDays(state.lastCountedDay, 1) : undefined;

  if (!qualifies) {
    if (policy.outageForgiven) {
      if (state.current > 0 && expectedDay === day) {
        next.lastCountedDay = day;
      }
      return { state: next, reachedMilestones: [], ended: false };
    }
    if (state.current > 0 && expectedDay === day) {
      next.recoverable = {
        days: state.current,
        missedDay: day,
        expiresAt: new Date(input.at.getTime() + policy.restoreWindowHours * 3_600_000),
      };
      next.current = 0;
    } else if (state.lastCountedDay && day > addUtcDays(state.lastCountedDay, 1)) {
      delete next.recoverable;
      next.current = 0;
    }
    return { state: next, reachedMilestones: [], ended: state.current > 0 && next.current === 0 };
  }

  if (state.lastCountedDay === addUtcDays(day, -1)) {
    next.current = state.current + 1;
  } else if (state.recoverable && input.at <= state.recoverable.expiresAt) {
    next.current = state.recoverable.days + 1;
  } else {
    next.current = 1;
  }
  next.best = Math.max(state.best, next.current);
  next.lastCountedDay = day;
  delete next.recoverable;
  const reachedMilestones = milestones
    .filter((milestone) => milestone.days === next.current)
    .map((milestone) => milestone.days)
    .sort((a, b) => a - b);
  return { state: next, reachedMilestones, ended: false };
}

export function restoreStreak(
  previous: StreakState,
  input: { now: Date; policy?: Partial<StreakPolicy> },
): { state: StreakState; restored: boolean; reason?: string } {
  const policy = { ...DEFAULT_POLICY, ...input.policy };
  const month = dayInTimeZone(input.now, policy.timeZone).slice(0, 7);
  const state = normalizeRestores(previous, month);
  if (!state.recoverable) {
    return { state, restored: false, reason: "No recent streak is eligible to restore." };
  }
  if (input.now > state.recoverable.expiresAt) {
    const expired = { ...state };
    delete expired.recoverable;
    return { state: expired, restored: false, reason: "The restore window has expired." };
  }
  if (state.restoresUsed >= policy.restoresPerMonth) {
    return { state, restored: false, reason: "No streak restores remain this month." };
  }
  const restored: StreakState = {
    ...state,
    current: state.recoverable.days + 1,
    best: Math.max(state.best, state.recoverable.days + 1),
    lastCountedDay: state.recoverable.missedDay,
    restoresUsed: state.restoresUsed + 1,
  };
  delete restored.recoverable;
  return { state: restored, restored: true };
}

export function milestoneRoleChanges(
  previous: number,
  current: number,
  roles: readonly StreakRole[],
  keepAfterLoss: boolean,
): { add: readonly string[]; remove: readonly string[] } {
  if (current > 0) {
    const add = roles
      .filter((role) => role.days <= current && role.days > previous)
      .map((role) => role.roleId);
    return { add, remove: [] };
  }
  return {
    add: [],
    remove: keepAfterLoss ? [] : roles.map((role) => role.roleId),
  };
}

function normalizeRestores(state: StreakState, month: string): StreakState {
  const copy = cloneState(state);
  if (copy.restoresMonth !== month) {
    copy.restoresMonth = month;
    copy.restoresUsed = 0;
  }
  return copy;
}

function cloneState(state: StreakState): StreakState {
  const recoverable = state.recoverable
    ? { ...state.recoverable, expiresAt: new Date(state.recoverable.expiresAt) }
    : undefined;
  const clone: StreakState = { ...state, restoresUsed: state.restoresUsed };
  if (recoverable) {
    clone.recoverable = recoverable;
  } else {
    delete clone.recoverable;
  }
  return clone;
}

function requiredPart(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): string {
  const value = parts.find((part) => part.type === type)?.value;
  if (!value) {
    throw new Error(`Missing date part: ${type}`);
  }
  return value;
}
