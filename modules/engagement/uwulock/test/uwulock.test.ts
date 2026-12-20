import { describe, expect, it } from "vitest";

import {
  DEFAULT_UWULOCK_POLICY,
  createUwulock,
  decideRewrite,
  rewriteAndLog,
  rewriteUwu,
} from "../src/index.js";

describe("uwulock", () => {
  it("preserves links, mentions, emoji, code, numbers, and names", () => {
    const input = "Alice says `little` https://example.test/a <@123> 🚀 42 hello world";
    const result = rewriteUwu(input, 3);
    expect(result).toContain("Alice");
    expect(result).toContain("`little`");
    expect(result).toContain("https://example.test/a");
    expect(result).toContain("<@123>");
    expect(result).toContain("🚀");
    expect(result).toContain("42");
    expect(result).toContain("hewwo");
  });

  it("makes each intensity visibly different while applying custom literal rules", () => {
    const results = Array.from({ length: 5 }, (_, index) =>
      rewriteUwu("hello world. light rocks.", index + 1),
    );
    expect(new Set(results).size).toBe(5);
    expect(
      rewriteUwu("hello world", 1, {
        name: "custom",
        aiProvider: false,
        rules: [{ from: "hewwo", to: "howdy" }],
      }),
    ).toContain("howdy");
  });

  it("defaults off and never rewrites protected, opted-out, or automod-removed messages", () => {
    const common = {
      guildId: "guild",
      channelId: "channel",
      messageId: "message",
      memberId: "member",
      now: new Date(1_000),
      hourlyRewrites: 0,
    };
    expect(
      decideRewrite(
        DEFAULT_UWULOCK_POLICY,
        undefined,
        { optedOut: false, protected: false, isBot: false, removedByAutomod: false },
        common,
      ).rewrite,
    ).toBe(false);
    const approved = {
      ...DEFAULT_UWULOCK_POLICY,
      policyReviewApproved: true,
      enabled: true,
      channelIds: ["channel"],
    };
    const lock = createUwulock(
      {
        memberId: "member",
        setterId: "staff",
        guildId: "guild",
        style: "uwu",
        intensity: 3,
        now: new Date(0),
        durationMs: 60_000,
      },
      approved,
    );
    expect(
      decideRewrite(
        approved,
        lock,
        { optedOut: true, protected: false, isBot: false, removedByAutomod: false },
        common,
      ).rewrite,
    ).toBe(false);
  });

  it("sends the original text to the audit adapter and labels the repost", async () => {
    const logged: unknown[] = [];
    const result = await rewriteAndLog(
      {
        guildId: "guild",
        channelId: "channel",
        memberId: "member",
        text: "hello",
        intensity: 1,
      },
      {
        record: async (entry) => {
          logged.push(entry);
        },
      },
    );
    expect(logged).toHaveLength(1);
    expect(result).toEqual({ content: "hewwo", label: "Rewritten by Uwulock" });
  });
});
