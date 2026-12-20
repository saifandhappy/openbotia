import { describe, expect, it } from "vitest";

import { MemoryStarboardStore, StarboardService } from "../src/index.js";
import type {
  Starboard,
  StarboardDiscordAdapter,
  StarboardEntry,
  StarboardMessage,
  StarboardTarget,
} from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Discord implements StarboardDiscordAdapter {
  count = 0;
  message: StarboardMessage = {
    channelId: "source",
    messageId: "message",
    authorId: "author",
    authorIsBot: false,
    createdAt: new Date(),
    channelIsNsfw: false,
    authorRoleIds: [],
    content: "hello",
    exists: true,
  };
  posts: number[] = [];
  edits: number[] = [];
  deletes: string[] = [];
  lastExcluded: string | undefined;

  async inspectMessage() {
    return { ...this.message, authorRoleIds: [...this.message.authorRoleIds] };
  }
  async reactionCount(
    _target: StarboardTarget,
    _channel: string,
    _message: string,
    _emoji: string,
    _entry: string | undefined,
    excludeUserId: string | undefined,
  ) {
    this.lastExcluded = excludeUserId;
    return this.count;
  }
  async channelIsNsfw() {
    return false;
  }
  async post(
    _target: StarboardTarget,
    _board: Starboard,
    _original: StarboardMessage,
    count: number,
  ) {
    this.posts.push(count);
    return `board-message-${this.posts.length}`;
  }
  async edit(_target: StarboardTarget, _board: Starboard, _entry: StarboardEntry, count: number) {
    this.edits.push(count);
  }
  async delete(_target: StarboardTarget, _board: Starboard, messageId: string) {
    this.deletes.push(messageId);
  }
}

describe("starboard service", () => {
  it("creates one entry, updates its count and removes it below threshold", async () => {
    const discord = new Discord();
    const store = new MemoryStarboardStore();
    const service = new StarboardService(store, discord, { maximumBoards: async () => 10 });
    const board = await service.add(target, "showcase", "⭐", 3);
    discord.count = 2;
    await service.reconcileReaction(target, {
      sourceChannelId: "source",
      sourceMessageId: "message",
      emoji: "⭐",
    });
    expect(discord.posts).toHaveLength(0);

    discord.count = 3;
    await service.reconcileReaction(target, {
      sourceChannelId: "source",
      sourceMessageId: "message",
      emoji: "⭐",
    });
    await service.reconcileReaction(target, {
      sourceChannelId: "source",
      sourceMessageId: "message",
      emoji: "⭐",
    });
    expect(discord.posts).toEqual([3]);
    expect(discord.lastExcluded).toBe("author");

    discord.count = 4;
    await service.reconcileReaction(target, {
      sourceChannelId: "source",
      sourceMessageId: "message",
      emoji: "⭐",
    });
    expect(discord.edits).toEqual([4]);

    discord.count = 1;
    await service.reconcileReaction(target, {
      sourceChannelId: "source",
      sourceMessageId: "message",
      emoji: "⭐",
    });
    expect(discord.deletes).toEqual(["board-message-1"]);
    expect(await store.entriesForBoard(target, board.id)).toHaveLength(0);
  });

  it("never sends age-restricted content to a general board", async () => {
    const discord = new Discord();
    discord.message.channelIsNsfw = true;
    discord.count = 10;
    const service = new StarboardService(new MemoryStarboardStore(), discord, {
      maximumBoards: async () => 10,
    });
    await service.add(target, "general", "⭐", 1);
    await service.reconcileReaction(target, {
      sourceChannelId: "source",
      sourceMessageId: "message",
      emoji: "⭐",
    });
    expect(discord.posts).toHaveLength(0);
  });
});
