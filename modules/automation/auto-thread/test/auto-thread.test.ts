import { describe, expect, it } from "vitest";

import { ThreadCreationQueue, decideAutoThread, renderThreadName } from "../src/index.js";
import type { AutoThreadMessage } from "../src/index.js";

function message(overrides: Partial<AutoThreadMessage> = {}): AutoThreadMessage {
  return {
    id: "message",
    channelId: "channel",
    authorId: "author",
    authorName: "Ada",
    authorDisplayName: "Ada Lovelace",
    authorRoleIds: [],
    content: "A useful discussion",
    authorIsBot: false,
    isSystem: false,
    isStickyPost: false,
    isReply: false,
    hasMedia: false,
    hasLink: false,
    timestamp: 1_000,
    ...overrides,
  };
}

const enabled = {
  enabled: true,
  filter: "all" as const,
  nameTemplate: "{user}: {message.preview}",
};

describe("auto-thread decisions", () => {
  it("creates sanitized names and skips bot, sticky, reply, and ignored-role messages", () => {
    const decision = decideAutoThread(enabled, message());
    expect(decision).toMatchObject({
      kind: "thread",
      name: "Ada: A useful discussion",
      stableId: "thread:message",
    });
    expect(decideAutoThread(enabled, message({ authorIsBot: true }))).toMatchObject({
      kind: "skip",
      reason: "bot",
    });
    expect(decideAutoThread(enabled, message({ isStickyPost: true }))).toMatchObject({
      kind: "skip",
      reason: "sticky",
    });
    expect(decideAutoThread(enabled, message({ isReply: true }))).toMatchObject({
      kind: "skip",
      reason: "reply",
    });
    expect(
      decideAutoThread(
        { ...enabled, ignoredRoleIds: ["ignored"] },
        message({ authorRoleIds: ["ignored"] }),
      ),
    ).toMatchObject({ kind: "skip", reason: "role" });
  });

  it("supports strict media-only channels", () => {
    const configuration = { ...enabled, filter: "media" as const, strict: true };
    expect(decideAutoThread(configuration, message())).toEqual({
      kind: "delete",
      reason: "strict_filter",
    });
    expect(decideAutoThread(configuration, message({ hasMedia: true })).kind).toBe("thread");
  });

  it("removes mentions and links and falls back when automod rejects a name", () => {
    expect(
      renderThreadName(
        "{message.preview}",
        {
          user: "Ada",
          displayName: "Ada",
          date: new Date("2026-01-01T00:00:00Z"),
          preview: "@everyone <@123> https://example.test",
        },
        "Safe fallback",
        [],
      ),
    ).not.toMatch(/@everyone|<@123>|https:/u);
    expect(
      renderThreadName(
        "secret",
        { user: "Ada", displayName: "Ada", date: new Date(), preview: "" },
        "Fallback",
        ["secret"],
      ),
    ).toBe("Fallback");
  });
});

describe("thread creation queue", () => {
  it("creates a burst in stable order without exceeding the per-channel rate", () => {
    const queue = new ThreadCreationQueue(1_000);
    const one = decideAutoThread(enabled, message({ id: "one" }));
    const two = decideAutoThread(enabled, message({ id: "two" }));
    const three = decideAutoThread(enabled, message({ id: "three" }));
    if (one.kind !== "thread" || two.kind !== "thread" || three.kind !== "thread") {
      throw new Error("expected thread plans");
    }
    expect(queue.enqueue(one, 0)).toBe(0);
    expect(queue.enqueue(two, 0)).toBe(1_000);
    expect(queue.enqueue(three, 0)).toBe(2_000);
    expect(queue.enqueue(three, 0)).toBe(-1);
    expect(queue.next(0)?.starterMessageId).toBe("one");
    expect(queue.next(500)).toBeUndefined();
    expect(queue.next(1_000)?.starterMessageId).toBe("two");
    expect(queue.next(2_000)?.starterMessageId).toBe("three");
  });
});
