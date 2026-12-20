import { describe, expect, it } from "vitest";

import { MINIMUM_STICKY_DEBOUNCE_MS, StickyStateMachine, parseStickyMode } from "../src/index.js";

describe("sticky state machine", () => {
  const configuration = {
    mode: "messages" as const,
    threshold: 2,
    debounceMs: MINIMUM_STICKY_DEBOUNCE_MS,
    quietGapMs: 1_000,
    script: "{content:Read the rules}",
    currentPostId: "old",
  };

  it("debounces busy channels and restores the persisted post identity", () => {
    const machine = new StickyStateMachine(configuration, { currentPostId: "old" });
    machine.onMessage({ messageId: "one", authorIsBot: false, isSystem: false }, 10_000);
    expect(machine.poll(10_000)).toEqual({ kind: "none" });
    expect(
      machine.onMessage({ messageId: "two", authorIsBot: false, isSystem: false }, 10_500),
    ).toMatchObject({ kind: "wait", readyAt: 13_500 });
    expect(machine.poll(13_499)).toMatchObject({ kind: "wait" });
    expect(machine.poll(13_500)).toMatchObject({
      kind: "repost",
      deleteMessageId: "old",
      suppressNotifications: true,
      allowedMentions: [],
      noLog: true,
    });
  });

  it("prevents duplicate reposts and recovers from a transient failure", () => {
    const machine = new StickyStateMachine({ ...configuration, threshold: 1 }, {});
    machine.onMessage({ messageId: "human", authorIsBot: false, isSystem: false }, 0);
    const plan = machine.poll(3_000);
    expect(plan.kind).toBe("repost");
    expect(machine.poll(3_000).kind).toBe("wait");
    expect(machine.failRepost(3_000)).toBe(6_000);
    expect(machine.poll(6_000).kind).toBe("repost");
    machine.completeRepost("new", 6_000);
    expect(machine.state.currentPostId).toBe("new");
    expect(
      machine.onMessage({ messageId: "new", authorIsBot: true, isSystem: false }, 7_000),
    ).toEqual({ kind: "ignored", reason: "bot" });
  });

  it("parses message and time modes with safety bounds", () => {
    expect(parseStickyMode("mode messages 4")).toEqual({ mode: "messages", threshold: 4 });
    expect(parseStickyMode("mode time 2m")).toEqual({ mode: "time", threshold: 120_000 });
    expect(() => parseStickyMode("mode time 1s")).toThrow(/3 seconds/);
  });
});
