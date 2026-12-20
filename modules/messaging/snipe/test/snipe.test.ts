import { describe, expect, it } from "vitest";

import { SnipeCache, maskSensitiveContent } from "../src/index.js";
import type { DeletedMessageEvent } from "../src/index.js";

function deleted(overrides: Partial<DeletedMessageEvent> = {}): DeletedMessageEvent {
  return {
    kind: "deleted",
    guildId: "guild",
    channelId: "channel",
    messageId: "message",
    authorId: "member",
    authorDisplayName: "Member",
    authorIsBot: false,
    channelIsAgeRestricted: false,
    capturedAt: 10_000,
    removalReason: "user",
    content: "hello",
    attachmentNames: ["file.txt"],
    ...overrides,
  };
}

describe("snipe privacy cache", () => {
  it("captures only eligible user deletions and expires them without persistence", () => {
    const cache = new SnipeCache({
      enabled: true,
      entriesPerChannel: 2,
      lifetimeMs: 5_000,
    });
    expect(cache.capture(deleted()).kind).toBe("stored");
    expect(cache.view("guild", "channel", "deleted", 1, 14_999)?.content).toBe("hello");
    expect(cache.view("guild", "channel", "deleted", 1, 15_000)).toBeUndefined();
    expect(cache.count()).toBe(0);
  });

  it("never stores automod, purge, bot, opted-out, excluded, or age-restricted messages", () => {
    const cache = new SnipeCache({
      enabled: true,
      entriesPerChannel: 10,
      lifetimeMs: 60_000,
      excludedChannelIds: ["excluded"],
    });
    expect(cache.capture(deleted({ removalReason: "automod" }))).toMatchObject({
      kind: "ignored",
      reason: "moderated",
    });
    expect(cache.capture(deleted({ removalReason: "purge" })).kind).toBe("ignored");
    expect(cache.capture(deleted({ authorIsBot: true })).kind).toBe("ignored");
    expect(cache.capture(deleted({ channelId: "excluded" })).kind).toBe("ignored");
    expect(cache.capture(deleted({ channelIsAgeRestricted: true })).kind).toBe("ignored");
    cache.optOut("guild", "member");
    expect(cache.capture(deleted())).toMatchObject({ kind: "ignored", reason: "optout" });
    expect(cache.count()).toBe(0);
  });

  it("clears histories and erases a user's entries immediately", () => {
    const cache = new SnipeCache({
      enabled: true,
      entriesPerChannel: 10,
      lifetimeMs: 60_000,
    });
    cache.capture(deleted({ messageId: "one", authorId: "one" }));
    cache.capture(deleted({ messageId: "two", authorId: "two" }));
    expect(cache.eraseUser("guild", "one")).toBe(1);
    expect(cache.clear("guild", "channel")).toBe(1);
  });

  it("masks token-like secrets and mentions on capture", () => {
    const secret = "ghp_abcdefghijklmnopqrstuvwxyz";
    const cache = new SnipeCache({
      enabled: true,
      entriesPerChannel: 10,
      lifetimeMs: 60_000,
    });
    const result = cache.capture(deleted({ content: `${secret} @everyone <@&123>` }));
    expect(result.kind).toBe("stored");
    if (result.kind !== "stored") throw new Error("expected stored entry");
    expect(result.entry.content).not.toContain(secret);
    expect(result.entry.content).toContain("[sensitive text masked]");
    expect(maskSensitiveContent("@everyone <@123>")).not.toMatch(/@everyone|<@123>/u);
  });

  it("reports a not-configured receipt renderer instead of pretending it rendered", () => {
    const cache = new SnipeCache({
      enabled: true,
      entriesPerChannel: 10,
      lifetimeMs: 60_000,
    });
    cache.capture(deleted());
    expect(
      cache.receipt(
        {
          guildId: "guild",
          channelId: "channel",
          index: 1,
          viewerCanAccessChannel: true,
          viewerIsAllowed: true,
        },
        11_000,
      ),
    ).toEqual({ status: "not_configured" });
  });
});
