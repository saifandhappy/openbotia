import { describe, expect, it } from "vitest";

import { AfkStateMachine, parseAfkCommand, sanitizeAfkReason } from "../src/index.js";

function set(machine: AfkStateMachine, now = 10_000) {
  return machine.set({
    memberId: "away",
    guildId: "guild",
    scope: "server",
    reason: "Lunch",
    now,
    safety: { status: "allowed" },
  });
}

describe("AFK state machine", () => {
  it("returns one self-deleting mention reply per actor and stores a capped private summary", () => {
    const machine = new AfkStateMachine();
    set(machine);
    const mention = {
      messageId: "message",
      channelId: "channel",
      guildId: "guild",
      actorId: "member",
      mentionedMemberIds: ["away"],
      content: "hey <@away>",
      authorIsBot: false,
      isMassMention: false,
      jumpUrl: "https://discord.test/message",
      timestamp: 70_000,
    };
    expect(machine.mention(mention)).toEqual([
      expect.objectContaining({
        kind: "mention_reply",
        deleteAfterSeconds: 10,
        allowedMentions: [],
      }),
    ]);
    expect(machine.mention({ ...mention, messageId: "again", timestamp: 71_000 })).toEqual([]);
    expect(machine.active("away", "guild", 71_000)?.mentions).toHaveLength(1);
  });

  it("does not end AFK for grace-period or command messages and summarizes return", () => {
    const machine = new AfkStateMachine();
    set(machine);
    expect(
      machine.onMemberMessage({
        memberId: "away",
        guildId: "guild",
        timestamp: 11_000,
        isAfkCommand: false,
      }),
    ).toBeUndefined();
    expect(
      machine.onMemberMessage({
        memberId: "away",
        guildId: "guild",
        timestamp: 20_000,
        isAfkCommand: false,
      }),
    ).toMatchObject({ kind: "returned", mentionCount: 0 });
    expect(machine.active("away", "guild", 20_000)).toBeUndefined();
  });

  it("supports global scope and automatic return expiry", () => {
    const machine = new AfkStateMachine();
    machine.set({
      memberId: "away",
      guildId: "first",
      scope: "global",
      reason: "Trip",
      now: 1_000,
      returnAt: 3_000,
      safety: { status: "allowed" },
    });
    expect(machine.active("away", "other-server", 2_999)?.scope).toBe("global");
    expect(machine.active("away", "other-server", 3_000)).toBeUndefined();
  });

  it("requires automod configuration for user reasons and blocks mention injection", () => {
    const machine = new AfkStateMachine();
    expect(() =>
      machine.set({
        memberId: "member",
        guildId: "guild",
        scope: "server",
        reason: "unsafe",
        now: 0,
      }),
    ).toThrow(/not configured/);
    expect(sanitizeAfkReason("@everyone <@&123>")).not.toMatch(/@everyone|<@&123>/u);
  });
});

describe("AFK parsing", () => {
  it("parses scope and relative or absolute return times", () => {
    expect(parseAfkCommand("until 2h Lunch --global", 0)).toMatchObject({
      scope: "global",
      returnAt: 7_200_000,
      reason: "Lunch",
    });
  });
});
