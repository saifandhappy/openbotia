import { describe, expect, it } from "vitest";

import { AlertRateLimiter, countSwearJarEvent, matchSwearWords, swearFine } from "../src/index.js";

describe("swear jar", () => {
  it("matches whole words, spacing, punctuation, and look-alike characters", () => {
    expect(
      matchSwearWords("That was s.p.a.c.e.d and sp4ced, but not misplaced.", ["spaced"]),
    ).toEqual([{ word: "spaced", count: 2 }]);
    expect(matchSwearWords("spaceship", ["space"])).toEqual([]);
  });

  it("never counts opt-outs or automod removals and rate-limits alerts", () => {
    const limiter = new AlertRateLimiter(1_000);
    expect(
      countSwearJarEvent(
        { memberId: "member", text: "darn", removedByAutomod: true },
        ["darn"],
        (member) => limiter.allow(member, 1),
      ),
    ).toBeUndefined();
    expect(
      countSwearJarEvent({ memberId: "member", text: "darn", optedOut: true }, ["darn"], (member) =>
        limiter.allow(member, 1),
      ),
    ).toBeUndefined();
    expect(
      countSwearJarEvent({ memberId: "member", text: "darn" }, ["darn"], (member) =>
        limiter.allow(member, 1),
      )?.alert,
    ).toBe(true);
    expect(
      countSwearJarEvent({ memberId: "member", text: "darn" }, ["darn"], (member) =>
        limiter.allow(member, 2),
      )?.alert,
    ).toBe(false);
  });

  it("caps fines at the member wallet", () => {
    expect(swearFine(5n, 12n, 3)).toBe(12n);
    expect(swearFine(0n, 12n, 3)).toBe(0n);
  });
});
