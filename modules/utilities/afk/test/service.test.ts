import { describe, expect, it } from "vitest";

import { AfkService, DEFAULT_AFK_CONFIGURATION, MemoryAfkStore } from "../src/index.js";
import type { AfkDiscordAdapter, AfkSchedulerAdapter } from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Discord implements AfkDiscordAdapter {
  replies: string[] = [];
  summaries: string[] = [];
  directMessages = 0;

  async applyNicknamePrefix() {
    return "Original";
  }

  async restoreNickname() {}

  async sendMentionReply(_target: unknown, _channel: string, content: string) {
    this.replies.push(content);
  }

  async sendMentionDm() {
    this.directMessages += 1;
  }

  async sendReturnSummary(_target: unknown, _channel: string, _member: string, content: string) {
    this.summaries.push(content);
  }
}

class Scheduler implements AfkSchedulerAdapter {
  scheduled = 0;

  async schedule() {
    this.scheduled += 1;
  }
}

function createService() {
  const store = new MemoryAfkStore();
  const discord = new Discord();
  const scheduler = new Scheduler();
  const service = new AfkService(
    store,
    {
      read: async () => ({
        ...DEFAULT_AFK_CONFIGURATION,
        nicknamePrefix: true,
      }),
    },
    { validate: async (_target, _member, reason) => reason },
    discord,
    scheduler,
  );
  return { service, store, discord, scheduler };
}

describe("AFK persistence service", () => {
  it("sanitises reasons, coalesces mention notices and ends after the grace window", async () => {
    const { service, store, discord } = createService();
    const at = new Date("2026-01-01T00:00:00Z");
    const status = await service.start(target, {
      memberId: "away",
      reason: "@everyone is noisy",
      dmMentions: true,
      now: at,
    });
    expect(status.reason).not.toContain("@everyone");

    const message = {
      memberId: "friend",
      mentionedMemberIds: ["away"],
      channelId: "channel",
      messageId: "message",
      jumpUrl: "https://discord.test/message",
      content: "hello",
      now: new Date(at.getTime() + 6_000),
    };
    await service.handleMessage(target, message);
    await service.handleMessage(target, {
      ...message,
      messageId: "message-again",
      now: new Date(at.getTime() + 7_000),
    });
    expect(discord.replies).toHaveLength(1);
    expect(discord.directMessages).toBe(1);
    expect(await store.mentions(status.id)).toHaveLength(1);

    await service.handleMessage(target, {
      memberId: "away",
      mentionedMemberIds: [],
      channelId: "channel",
      messageId: "return",
      jumpUrl: "https://discord.test/return",
      content: "back",
      now: new Date(at.getTime() + 8_000),
    });
    expect(discord.summaries[0]).toContain("1 mention");
    await expect(store.effective(target, "away")).resolves.toBeUndefined();
  });

  it("schedules timed returns and only expires the matching status", async () => {
    const { service, scheduler } = createService();
    const at = new Date("2026-01-01T00:00:00Z");
    const status = await service.start(target, {
      memberId: "away",
      reason: "Away",
      returnAt: new Date(at.getTime() + 60_000),
      now: at,
    });
    expect(scheduler.scheduled).toBe(1);
    await expect(
      service.expire(target, "away", status.id, new Date(at.getTime() + 59_000)),
    ).resolves.toBe(false);
    await expect(
      service.expire(target, "away", status.id, new Date(at.getTime() + 60_001)),
    ).resolves.toBe(true);
  });
});
