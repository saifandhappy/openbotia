import { describe, expect, it } from "vitest";

import {
  ResponderMatcher,
  applyResponderLimit,
  compileSafeRegex,
  parseResponderDefinition,
  planReactionEmojis,
  validateResponder,
} from "../src/index.js";
import type { IncomingMessage, ResponderRecord } from "../src/index.js";

function message(overrides: Partial<IncomingMessage> = {}): IncomingMessage {
  return {
    id: "message",
    content: "hello there",
    authorId: "member",
    channelId: "channel",
    authorRoleIds: ["member-role"],
    authorIsBot: false,
    timestamp: 1_000,
    ...overrides,
  };
}

function responder(overrides: Partial<ResponderRecord> = {}): ResponderRecord {
  return {
    id: "responder",
    trigger: "hello",
    mode: "word",
    responseScript: "Welcome!",
    ...overrides,
  };
}

describe("responder matching", () => {
  it("orders exact matches ahead of word, contains, and regex matches", () => {
    const matcher = new ResponderMatcher([
      responder({ id: "regex", mode: "regex", trigger: "hello" }),
      responder({ id: "contains", mode: "contains", trigger: "ell" }),
      responder({ id: "word", mode: "word", trigger: "hello" }),
      responder({ id: "exact", mode: "exact", trigger: "hello" }),
    ]);
    expect(matcher.match(message({ content: "hello" }))).toMatchObject({
      kind: "matched",
      responder: { id: "exact" },
    });
  });

  it("honours word boundaries, roles, channels, cooldowns, and bot suppression", () => {
    const matcher = new ResponderMatcher([
      responder({ allowedRoleIds: ["staff"], flags: { cooldownSeconds: 10 } }),
    ]);
    expect(matcher.match(message({ authorRoleIds: ["staff"] }))).toMatchObject({
      kind: "matched",
    });
    expect(matcher.match(message({ authorRoleIds: ["staff"], timestamp: 2_000 }), 2_000)).toEqual({
      kind: "none",
      reason: "cooldown",
    });
    expect(matcher.match(message({ content: "shello", authorRoleIds: ["staff"] }))).toEqual({
      kind: "none",
      reason: "no_match",
    });
    expect(matcher.match(message({ authorRoleIds: [] }))).toEqual({
      kind: "none",
      reason: "restricted",
    });
    expect(matcher.match(message({ authorIsBot: true, authorRoleIds: ["staff"] }))).toEqual({
      kind: "none",
      reason: "bot_or_webhook",
    });
  });

  it("rejects hostile regexes and self-triggering responses", () => {
    expect(() => compileSafeRegex("(a+)+$")).toThrow();
    expect(() => compileSafeRegex("a?b?c?")).toThrow(/Ambiguous/);
    expect(() => compileSafeRegex("[0-9]{2,101}")).toThrow(/100/);
    expect(
      validateResponder(responder({ mode: "contains", responseScript: "hello!" })),
    ).toContainEqual(expect.stringContaining("loop"));
    expect(parseResponderDefinition("hello, welcome --strict --reply --cooldown 30")).toMatchObject(
      { mode: "exact", flags: { reply: true, cooldownSeconds: 30 } },
    );
  });
});

describe("reaction planning", () => {
  it("combines distinct matching emojis in order and caps at Discord's limit", () => {
    const many = Array.from({ length: 15 }, (_, index) => `:${index}:`);
    const result = planReactionEmojis(
      [
        { id: "keyword", keyword: "hello", emoji: many },
        { id: "event", event: "images", emoji: [":image:", ...many] },
      ],
      message({ hasImage: true }),
    );
    expect(result).toHaveLength(16);
    expect(result[0]).toBe(":0:");
    expect(result.at(-1)).toBe(":image:");
  });

  it("pauses entries over an entitlement limit without deleting them", () => {
    const entries = [responder({ id: "1" }), responder({ id: "2" })];
    const limited = applyResponderLimit(entries, 1);
    expect(limited).toHaveLength(2);
    expect(limited[0]).toMatchObject({ paused: false });
    expect(limited[1]).toMatchObject({ paused: true });
  });
});
