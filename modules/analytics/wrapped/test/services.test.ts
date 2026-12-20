import { describe, expect, it, vi } from "vitest";

import { AiNotConfiguredError } from "@openbotia/ai";

import { AwardsService, RecapService, WrappedPolicyError } from "../src/index.js";
import type { ActivityStat, AwardCandidate } from "../src/index.js";

const tenant = { botId: "bot-a", guildId: "guild-a", userId: "member-a" };
const member: ActivityStat = {
  memberId: "member-a",
  displayName: "Member A",
  statsOptedIn: true,
  allowPeopleCard: true,
  messages: 120,
  voiceMs: 3_600_000,
  activeDays: 90,
  busiestDay: "2026-06-01",
  usualHour: 18,
  longestStreak: 12,
  levelsGained: 4,
  rankChange: 2,
  topChannels: ["general"],
  mostRepliedTo: {
    memberId: "member-b",
    displayName: "Member B",
    allowPeopleCard: true,
  },
};
const candidate = (memberId: string, messages: number): AwardCandidate => ({
  memberId,
  statsOptedIn: true,
  antiFarmingPassed: true,
  messages,
  previousMessages: 2,
  voiceMs: messages * 1_000,
  netInvites: messages,
  streak: messages,
  accountCreatedAt: "2025-01-01T00:00:00.000Z",
  joinedAt: "2025-02-01T00:00:00.000Z",
});
const voter = (memberId: string) => ({
  memberId,
  accountCreatedAt: "2025-01-01T00:00:00.000Z",
  joinedAt: "2025-02-01T00:00:00.000Z",
});

describe("Wrapped privacy", () => {
  it("keeps member recaps private, filters people consent, and excludes stats opt-outs", () => {
    const service = new RecapService({ minimumHistoryDays: 365 });
    const recap = service.member(tenant, member, 120, "2026");

    expect(recap).toMatchObject({ visibility: "private", partial: true });
    expect(recap.cards.map((card) => card.id)).toContain("people");
    expect(
      service
        .member(
          tenant,
          { ...member, mostRepliedTo: { ...member.mostRepliedTo!, allowPeopleCard: false } },
          365,
        )
        .cards.map((card) => card.id),
    ).not.toContain("people");
    expect(service.member(tenant, { ...member, statsOptedIn: false }, 365).cards).toEqual([]);

    expect(() => service.share(tenant, recap, "member-b")).toThrow(WrappedPolicyError);
    expect(service.share(tenant, recap, "member-a").visibility).toBe("shared");
  });

  it("keeps non-AI recap generation available but fails optional AI summary explicitly", async () => {
    const service = new RecapService();
    const recap = service.member(tenant, member, 365);
    await expect(service.writtenSummary(tenant, recap)).rejects.toBeInstanceOf(
      AiNotConfiguredError,
    );
  });
});

describe("monthly awards", () => {
  it("selects deterministic winners and never includes opted-out or farmed stats", async () => {
    const rotate = vi.fn(async () => undefined);
    const service = new AwardsService({
      now: () => new Date("2026-12-19T00:00:00.000Z"),
      roles: { rotate },
    });
    const result = await service.runAutomatic(
      tenant,
      "2026-11",
      "most-active",
      [
        candidate("member-a", 10),
        candidate("member-b", 50),
        { ...candidate("member-c", 100), antiFarmingPassed: false },
        { ...candidate("member-d", 1_000), statsOptedIn: false },
      ],
      "old-winner",
    );

    expect(result.winnerId).toBe("member-b");
    expect(rotate).toHaveBeenCalledWith(tenant, "most-active", "old-winner", "member-b");
  });

  it("prevents self-nomination and repeat voting", () => {
    const service = new AwardsService({
      now: () => new Date("2026-12-19T00:00:00.000Z"),
    });
    expect(() =>
      service.nominate(tenant, "2026-11", candidate("member-a", 10), voter("member-a")),
    ).toThrow("themselves");
    service.nominate(tenant, "2026-11", candidate("member-b", 10), voter("member-a"));
    service.vote(tenant, "2026-11", "most-helpful", voter("member-a"), "member-b");
    expect(() =>
      service.vote(tenant, "2026-11", "most-helpful", voter("member-a"), "member-b"),
    ).toThrow("already voted");
  });
});
