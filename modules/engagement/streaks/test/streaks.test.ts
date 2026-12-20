import { describe, expect, it } from "vitest";

import {
  dayInTimeZone,
  emptyStreakState,
  evaluateStreakDay,
  milestoneRoleChanges,
  restoreStreak,
} from "../src/index.js";

describe("streaks", () => {
  it("extends consecutive days, ends a missed streak, and restores it in the window", () => {
    const start = emptyStreakState();
    const one = evaluateStreakDay(start, {
      at: new Date("2026-01-01T12:00:00.000Z"),
      messages: 1,
    }).state;
    const two = evaluateStreakDay(one, {
      at: new Date("2026-01-02T12:00:00.000Z"),
      messages: 1,
    }).state;
    const missed = evaluateStreakDay(two, {
      at: new Date("2026-01-03T12:00:00.000Z"),
      messages: 0,
    });
    expect(missed.ended).toBe(true);
    expect(missed.state.current).toBe(0);

    const restored = restoreStreak(missed.state, {
      now: new Date("2026-01-04T12:00:00.000Z"),
    });
    expect(restored.restored).toBe(true);
    expect(restored.state.current).toBe(3);
    expect(restored.state.restoresUsed).toBe(1);
  });

  it("does not end streaks for a recorded outage day and respects timezone boundaries", () => {
    const first = evaluateStreakDay(emptyStreakState(), {
      at: new Date("2026-01-01T12:00:00.000Z"),
      messages: 1,
      policy: { timeZone: "America/Los_Angeles" },
    }).state;
    const outage = evaluateStreakDay(first, {
      at: new Date("2026-01-02T12:00:00.000Z"),
      messages: 0,
      policy: { timeZone: "America/Los_Angeles", outageForgiven: true },
    }).state;
    expect(outage.current).toBe(1);
    expect(
      evaluateStreakDay(outage, {
        at: new Date("2026-01-03T12:00:00.000Z"),
        messages: 1,
        policy: { timeZone: "America/Los_Angeles" },
      }).state.current,
    ).toBe(2);
    expect(dayInTimeZone(new Date("2026-01-02T01:00:00.000Z"), "America/Los_Angeles")).toBe(
      "2026-01-01",
    );
  });

  it("adds and removes milestone roles according to the keep policy", () => {
    const roles = [
      { days: 3, roleId: "role-3" },
      { days: 10, roleId: "role-10" },
    ];
    expect(milestoneRoleChanges(2, 3, roles, false)).toEqual({
      add: ["role-3"],
      remove: [],
    });
    expect(milestoneRoleChanges(3, 0, roles, false).remove).toEqual(["role-3", "role-10"]);
  });
});
