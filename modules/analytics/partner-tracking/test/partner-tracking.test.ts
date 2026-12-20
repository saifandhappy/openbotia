import { describe, expect, it } from "vitest";

import {
  evaluatePartnership,
  extractDiscordInvites,
  partnerLeaderboard,
  reversePartnership,
  type InviteResolver,
} from "../src/index.js";

const resolver: InviteResolver = {
  descriptor: {
    name: "discord",
    kind: "discord-invite",
    terms: "official-api",
    requirements: ["discord_bot_token"],
    rateLimitPerMinute: 60,
  },
  configured: () => true,
  resolve: async (code) => ({
    code,
    guildId: "partner",
    guildName: "Partner",
    memberCount: 100,
  }),
};

const policy = {
  ownGuildId: "home",
  managerRoleIds: ["manager"],
  partnerChannelIds: ["channel"],
  cooldownMs: 86_400_000,
  xpPerPartnership: 10,
  reversalWindowMs: 300_000,
};

describe("partner tracking", () => {
  it("extracts invites, verifies one record, and blocks repeats in cooldown", async () => {
    expect(extractDiscordInvites("Join https://discord.gg/AbC-123")).toEqual(["abc-123"]);
    const result = await evaluatePartnership(
      {
        id: "record",
        botId: "bot",
        guildId: "home",
        channelId: "channel",
        managerId: "manager-id",
        managerRoleIds: ["manager"],
        messageId: "message",
        text: "Partner: https://discord.com/invite/partner",
        recordedAt: new Date(1_000),
      },
      policy,
      [
        {
          id: "old",
          botId: "bot",
          guildId: "home",
          managerId: "other",
          messageId: "old-message",
          partnerGuildId: "partner",
          inviteCode: "partner",
          verified: true,
          rewardedXp: 10,
          recordedAt: new Date(0),
        },
      ],
      resolver,
    );
    expect(result.reward).toBe(false);
    expect(result.reason).toMatch(/cooldown/);
  });

  it("does not claim configured when invite resolution is absent and reverses recent deletes", async () => {
    const input = {
      id: "record",
      botId: "bot",
      guildId: "home",
      channelId: "channel",
      managerId: "manager-id",
      managerRoleIds: ["manager"],
      messageId: "message",
      text: "https://discord.gg/partner",
      recordedAt: new Date(1_000),
    };
    expect((await evaluatePartnership(input, policy, [], undefined)).reward).toBe(false);
    const verified = await evaluatePartnership(input, policy, [], resolver);
    expect(verified.record.verified).toBe(true);
    expect(reversePartnership(verified.record, new Date(10_000), 300_000)).toEqual({
      reverse: true,
      xp: 10,
    });
    expect(partnerLeaderboard([verified.record])).toEqual([
      { memberId: "manager-id", count: 1, xp: 10 },
    ]);
  });
});
