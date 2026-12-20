import { describe, expect, it } from "vitest";

import { CountingStateMachine, evaluateSafeExpression, parseCountingValue } from "../src/index.js";

const configuration = {
  mode: "strict" as const,
  savesPerDay: 0,
  allowExpressions: true,
  nonNumberAction: "delete" as const,
};

function message(id: string, authorId: string, content: string, expectedRevision?: number) {
  return {
    id,
    authorId,
    content,
    authorIsBot: false,
    timestamp: Date.parse("2026-01-01T00:00:00Z"),
    ...(expectedRevision !== undefined ? { expectedRevision } : {}),
  };
}

describe("counting state machine", () => {
  it("accepts the next integer and rejects a double count", () => {
    const game = new CountingStateMachine(configuration);
    expect(game.process(message("one", "member-one", "1"))).toMatchObject({
      kind: "accepted",
      value: 1,
      reaction: "tick",
    });
    expect(game.process(message("two", "member-one", "2"))).toMatchObject({
      kind: "rejected",
      reason: "double_count",
      action: "reset",
      resetTo: 0,
    });
    expect(game.state.memberStats["member-one"]).toEqual({ correct: 1, mistakes: 1 });
  });

  it("uses compare-and-set semantics for simultaneous numbers", () => {
    const game = new CountingStateMachine(configuration);
    expect(game.process(message("a", "one", "1", 0)).kind).toBe("accepted");
    expect(game.process(message("b", "two", "1", 0))).toMatchObject({
      kind: "rejected",
      reason: "late_duplicate",
      action: "delete",
    });
  });

  it("lets a save absorb a strict mistake and refills by day", () => {
    const game = new CountingStateMachine({ ...configuration, savesPerDay: 1 });
    game.process(message("one", "one", "1"));
    expect(game.process(message("bad", "two", "3"))).toMatchObject({
      kind: "rejected",
      action: "delete",
      saveUsed: true,
    });
    expect(game.state.current).toBe(1);
    expect(game.state.savesRemaining).toBe(0);
  });

  it("reminds on an edit or deletion of the latest accepted message", () => {
    const game = new CountingStateMachine(configuration);
    game.process(message("one", "member", "1"));
    expect(game.onLatestMutation("one")).toMatchObject({
      kind: "remind",
      current: 1,
      replacement: true,
    });
    expect(game.onLatestMutation("older")).toEqual({ kind: "none" });
  });
});

describe("safe counting expressions", () => {
  it("evaluates bounded arithmetic without executing arbitrary code", () => {
    expect(evaluateSafeExpression("40 + 2")).toBe(42);
    expect(evaluateSafeExpression("(6 + 1) * 6")).toBe(42);
    expect(() => evaluateSafeExpression("globalThis.process")).toThrow();
    expect(() => evaluateSafeExpression("1 / 0")).toThrow(/zero/);
    expect(parseCountingValue("４２", true)).toEqual({ kind: "invalid" });
    expect(parseCountingValue("40+2 trailing", true)).toEqual({ kind: "invalid" });
  });
});
