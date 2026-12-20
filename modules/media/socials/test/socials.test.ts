import { describe, expect, it } from "vitest";

import {
  SocialProviderRegistry,
  planFeedFanout,
  selectFeedItems,
  type SocialItem,
  type SocialProvider,
} from "../src/index.js";

const item = (id: string, minute: number, sensitive = false): SocialItem => ({
  id,
  account: "account",
  url: `https://example.test/${id}`,
  text: id,
  author: "author",
  publishedAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
  sensitive,
  isReply: false,
  isRepost: false,
  mediaUrls: [],
});

describe("socials", () => {
  it("rejects unofficial adapters from the core registry", () => {
    const provider: SocialProvider = {
      descriptor: {
        name: "scraper",
        platform: "test",
        kind: "social",
        terms: "unofficial",
        requirements: [],
        rateLimitPerMinute: 1,
        supportsFeeds: true,
        supportsLookups: true,
      },
      configured: () => true,
      lookup: async () => undefined,
      list: async () => ({ items: [] }),
    };
    expect(() => new SocialProviderRegistry().register(provider)).toThrow(/Unofficial/);
  });

  it("orders and deduplicates feeds from a durable cursor and protects general channels", () => {
    const results = selectFeedItems(
      [item("third", 3), item("first", 1), item("unsafe", 2, true), item("first", 1)],
      undefined,
      { include: [], exclude: [], noReplies: false, noReposts: false },
      false,
      20,
    );
    expect(results.map((result) => result.id)).toEqual(["first", "third"]);
    expect(
      selectFeedItems(
        results,
        "first",
        {
          include: [],
          exclude: [],
          noReplies: false,
          noReposts: false,
        },
        true,
        20,
      ).map((result) => result.id),
    ).toEqual(["third"]);
  });

  it("fans out one provider-account response to multiple subscriptions", () => {
    const deliveries = planFeedFanout(
      [
        {
          id: "one",
          provider: "rss",
          account: "Example",
          destinationChannelId: "a",
          paused: false,
          filter: { include: [], exclude: [], noReplies: false, noReposts: false },
          isAgeRestricted: false,
        },
        {
          id: "two",
          provider: "rss",
          account: "example",
          destinationChannelId: "b",
          paused: false,
          filter: { include: [], exclude: [], noReplies: false, noReposts: false },
          isAgeRestricted: false,
        },
      ],
      new Map([["rss:example", [item("one", 1)]]]),
    );
    expect(deliveries.map((delivery) => delivery.subscriptionId)).toEqual(["one", "two"]);
  });
});
