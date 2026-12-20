import { describe, expect, it } from "vitest";

import {
  ConfessionService,
  DEFAULT_CONFESSION_CONFIGURATION,
  MemoryConfessionStore,
} from "../src/index.js";
import type {
  Confession,
  ConfessionConfiguration,
  ConfessionDiscordAdapter,
} from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Discord implements ConfessionDiscordAdapter {
  posted: Confession[] = [];
  replies = 0;
  reports = 0;
  deletes = 0;
  votes = new Map<string, number>();
  moderator = true;
  async post(_target: unknown, confession: Confession) {
    this.posted.push(structuredClone(confession));
    return {
      channelId: "confessions",
      messageId: `message-${confession.sequence}`,
    };
  }
  async addVoting() {
    return;
  }
  async reply() {
    this.replies += 1;
  }
  async report() {
    this.reports += 1;
  }
  async delete() {
    this.deletes += 1;
  }
  async voteBalance(_target: unknown, confession: Confession) {
    return this.votes.get(confession.id) ?? 0;
  }
  async postWeeklyTop() {
    return;
  }
  async isModerator() {
    return this.moderator;
  }
}

function createService(patch: Partial<ConfessionConfiguration> = {}) {
  const discord = new Discord();
  const store = new MemoryConfessionStore();
  const service = new ConfessionService(
    store,
    {
      read: async () => ({
        ...DEFAULT_CONFESSION_CONFIGURATION,
        channelId: "confessions",
        ...patch,
      }),
    },
    discord,
  );
  return { discord, store, service };
}

describe("confession service", () => {
  it("stores a keyed author hash, neutralises mentions and enforces cooldown", async () => {
    const { service, store } = createService();
    const at = new Date("2026-01-01T00:00:00Z");
    const first = await service.submit(target, {
      authorId: "author",
      body: "@everyone hello",
      now: at,
    });
    expect(first.authorId).toBeNull();
    expect(first.authorKey).toHaveLength(64);
    expect(first.body).not.toContain("@everyone");
    await expect(
      service.submit(target, {
        authorId: "author",
        body: "again",
        now: new Date(at.getTime() + 1_000),
      }),
    ).rejects.toThrow("Wait");
    expect(await store.secret(target)).toBeInstanceOf(Uint8Array);
  });

  it("holds review submissions and blind-mutes the right author", async () => {
    const { service, discord } = createService({ reviewBeforePosting: true });
    const first = await service.submit(target, {
      authorId: "author",
      body: "please review",
    });
    expect(first.state).toBe("pending");
    expect(discord.posted).toHaveLength(0);
    await service.approve(target, first.sequence, "staff");
    expect(discord.posted).toHaveLength(1);

    await service.mute(target, first.sequence, "staff");
    await expect(
      service.submit(target, {
        authorId: "author",
        body: "later",
        now: new Date(Date.now() + 120_000),
      }),
    ).rejects.toThrow("muted");
  });
});
