import { describe, expect, it } from "vitest";

import {
  SlidingRateLimiter,
  lastFmConfigured,
  reconcileCrowns,
  renderNowPlaying,
  whoKnows,
  type LastFmProvider,
} from "../src/index.js";

const provider = (configured: boolean): LastFmProvider => ({
  descriptor: {
    name: "lastfm",
    kind: "music-metadata",
    terms: "official-api",
    requirements: ["api_key"],
    rateLimitPerSecond: 5,
    attribution: "Data by Last.fm",
  },
  configured: () => configured,
  recent: async () => [],
  top: async () => [],
  nowPlaying: async () => undefined,
  itemPlays: async () => 0,
});

describe("Last.fm", () => {
  it("does not claim configuration without an operator key and enforces the key limiter", () => {
    expect(lastFmConfigured(undefined)).toBe(false);
    expect(lastFmConfigured(provider(false))).toBe(false);
    const limiter = new SlidingRateLimiter(2, 1_000);
    expect(limiter.consume(1).allowed).toBe(true);
    expect(limiter.consume(2).allowed).toBe(true);
    expect(limiter.consume(3)).toEqual({ allowed: false, retryAfterMs: 998 });
  });

  it("ranks local play counts, excludes private members, and moves crowns", () => {
    const rows = [
      { memberId: "one", artist: "Artist", plays: 20, privacy: "server" as const },
      { memberId: "two", artist: "Artist", plays: 40, privacy: "public" as const },
      { memberId: "hidden", artist: "Artist", plays: 100, privacy: "private" as const },
    ];
    expect(whoKnows(rows, "artist").map((row) => row.memberId)).toEqual(["two", "one"]);
    expect(reconcileCrowns("guild", rows, 30)).toEqual([
      { guildId: "guild", artist: "Artist", memberId: "two", plays: 40 },
    ]);
    const overtaken = reconcileCrowns(
      "guild",
      rows.map((row) => (row.memberId === "one" ? { ...row, plays: 50 } : row)),
      30,
    );
    expect(overtaken[0]?.memberId).toBe("one");
  });

  it("renders deterministic custom layouts without executing scripts", () => {
    const rendered = renderNowPlaying(
      "{artist} — {track} ({artist.plays}) {unknown}",
      {
        name: "Song",
        artist: "Singer",
        album: "Album",
        nowPlaying: true,
      },
      { scrobbles: 1, trackPlays: 2, artistPlays: 3 },
    );
    expect(rendered).toBe("Singer — Song (3) ");
  });
});
