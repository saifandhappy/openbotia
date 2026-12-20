import { describe, expect, it } from "vitest";

import { GiveawayStateMachine, parseGiveawayStart, renderGiveawayTemplate } from "../src/index.js";
import type { GiveawayMember } from "../src/index.js";

function machine(claimWindowMs?: number): GiveawayStateMachine {
  return new GiveawayStateMachine({
    id: "giveaway",
    hostId: "host",
    prize: "Prize",
    winnerCount: 2,
    startedAt: 0,
    endsAt: 60_000,
    ...(claimWindowMs !== undefined ? { claimWindowMs } : {}),
    requirements: { requiredRoleIds: ["eligible"] },
  });
}

function member(id: string, overrides: Partial<GiveawayMember> = {}): GiveawayMember {
  return {
    id,
    roleIds: ["eligible"],
    level: 3,
    accountCreatedAt: 0,
    guildJoinedAt: 0,
    ...overrides,
  };
}

function first(exclusiveMaximum: number): number {
  expect(exclusiveMaximum).toBeGreaterThan(0);
  return 0;
}

describe("giveaway entries and draws", () => {
  it("checks requirements and allows a member to leave by entering again", () => {
    const giveaway = machine();
    expect(giveaway.enter(member("one", { roleIds: [] }), 1_000)).toMatchObject({
      kind: "rejected",
      reason: /role/,
    });
    expect(giveaway.enter(member("one"), 1_000)).toEqual({ kind: "entered", weight: 1 });
    expect(giveaway.enter(member("one"), 2_000)).toEqual({
      kind: "already_entered",
      action: "leave",
    });
  });

  it("draws without replacement, records evidence, and never rerolls a winner", () => {
    const giveaway = machine();
    giveaway.enter(member("one"), 1_000);
    giveaway.enter(member("two"), 2_000);
    giveaway.enter(member("three"), 3_000);
    const winners = giveaway.end(60_000, undefined, first);
    expect(winners.map((winner) => winner.memberId)).toEqual(["one", "two"]);
    expect(giveaway.state.evidence[0]).toMatchObject({
      entrantCount: 3,
      weightedEntryCount: 3,
      randomValues: [0, 0],
      winnerIds: ["one", "two"],
    });
    const rerolled = giveaway.reroll(1, 61_000, undefined, first);
    expect(rerolled.map((winner) => winner.memberId)).toEqual(["three"]);
  });

  it("replaces expired claims within the retry limit", () => {
    const giveaway = machine(60_000);
    for (const id of ["one", "two", "three"]) giveaway.enter(member(id), 1_000);
    giveaway.end(60_000, undefined, first);
    expect(giveaway.claim("one", 61_000)).toBe(true);
    const expired = giveaway.expireClaims(130_001, undefined, first);
    expect(expired.map((winner) => winner.memberId)).toEqual(["three"]);
    expect(giveaway.state.winners.filter((winner) => winner.state === "selected")).toHaveLength(1);
  });
});

describe("giveaway command parsing", () => {
  it("parses duration, weighted roles, requirements, and claim flags", () => {
    expect(
      parseGiveawayStart(
        '1d 3 "A rare prize" --role eligible --minlevel 2 --claim 5m --bonus eligible:4 --host host --image https://example.test/prize.png --colour #123abc',
      ),
    ).toMatchObject({
      durationMs: 86_400_000,
      winners: 3,
      prize: "A rare prize",
      claimWindowMs: 300_000,
      hostId: "host",
      imageUrl: "https://example.test/prize.png",
      colour: "#123abc",
      requirements: { requiredRoleIds: ["eligible"], minimumLevel: 2 },
    });
  });

  it("renders templates without mass-mention injection", () => {
    expect(
      renderGiveawayTemplate("{entries}/{winners} @everyone", {
        entries: 2,
        winners: 1,
        endsAt: "soon",
        ended: false,
        host: "@everyone",
      }),
    ).not.toContain("@everyone");
  });
});
