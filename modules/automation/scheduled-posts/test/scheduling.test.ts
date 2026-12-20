import { describe, expect, it } from "vitest";

import {
  ScheduledPostStateMachine,
  TimerStateMachine,
  nextCalendarOccurrence,
  parseCalendarRule,
  parseOneOffTime,
  parseTimerInterval,
} from "../src/index.js";

describe("timer state machine", () => {
  it("parses bounded compound intervals", () => {
    expect(parseTimerInterval("1h30m")).toBe(5_400_000);
    expect(() => parseTimerInterval("5s")).toThrow(/60000/);
  });

  it("skips quiet runs and advances atomically", () => {
    const timer = new TimerStateMachine({
      id: "timer",
      intervalMs: 60_000,
      nextRunAt: 60_000,
      activityRequired: 3,
      state: "active",
      deletePrevious: true,
    });
    timer.recordActivity(2);
    expect(timer.claim(60_000)).toEqual({ kind: "skipped", reason: "quiet" });
    expect(timer.state.nextRunAt).toBe(120_000);
    timer.recordActivity();
    const decision = timer.claim(120_000);
    expect(decision.kind).toBe("run");
    if (decision.kind !== "run") throw new Error("expected timer run");
    timer.complete(decision.revision, "post", 120_100);
    expect(timer.state).toMatchObject({
      state: "active",
      activitySincePost: 0,
      previousPostId: "post",
      nextRunAt: 180_000,
    });
  });

  it("allows only the current run to complete", () => {
    const timer = new TimerStateMachine({
      id: "timer",
      intervalMs: 1_000,
      nextRunAt: 0,
      activityRequired: 0,
      state: "active",
      deletePrevious: false,
    });
    const run = timer.claim(0);
    if (run.kind !== "run") throw new Error("expected run");
    expect(() => timer.complete(run.revision + 1, "post", 1)).toThrow(/current timer run/);
  });
});

describe("calendar schedules", () => {
  it("keeps 09:00 local time across a daylight-saving change", () => {
    const rule = parseCalendarRule("every Monday at 09:00");
    expect(rule).toEqual({ kind: "weekly", weekday: 1, hour: 9, minute: 0 });
    const marchTwo = new Date("2026-03-02T14:00:00.000Z");
    expect(nextCalendarOccurrence(rule, marchTwo, "America/New_York").toISOString()).toBe(
      "2026-03-09T13:00:00.000Z",
    );
  });

  it("sends or records a missed one-off post according to lateness", () => {
    const current = new ScheduledPostStateMachine({
      id: "soon",
      nextRunAt: 10_000,
      state: "pending",
    });
    expect(current.claim(30_000, 3_600_000)).toMatchObject({ kind: "run", lateByMs: 20_000 });
    expect(current.complete(31_000).state).toBe("completed");

    const missed = new ScheduledPostStateMachine({
      id: "late",
      nextRunAt: 10_000,
      state: "pending",
    });
    expect(missed.claim(3_611_000, 3_600_000)).toMatchObject({
      kind: "missed",
      lateByMs: 3_601_000,
    });
    expect(missed.state.state).toBe("missed");

    const repeating = new ScheduledPostStateMachine({
      id: "repeat",
      nextRunAt: Date.parse("2026-01-01T00:00:00Z"),
      state: "pending",
      timezone: "UTC",
      repeatRule: { kind: "daily", hour: 0, minute: 0 },
    });
    expect(repeating.claim(Date.parse("2026-01-03T12:00:00Z"), 3_600_000)).toEqual({
      kind: "missed",
      lateByMs: 216_000_000,
      nextRunAt: Date.parse("2026-01-04T00:00:00Z"),
    });
  });

  it("parses one-off timezone times and rejects nonexistent local times", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(parseOneOffTime("2026-01-02 09:00", "America/New_York", now)).toBe(
      Date.parse("2026-01-02T14:00:00Z"),
    );
    expect(() =>
      nextCalendarOccurrence(
        { kind: "daily", hour: 2, minute: 30 },
        new Date("2026-03-07T12:00:00Z"),
        "America/New_York",
      ),
    ).toThrow(/does not exist/);
  });
});
