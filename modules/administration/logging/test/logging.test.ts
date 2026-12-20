import { describe, expect, it, vi } from "vitest";

import {
  batchLogEntries,
  LoggingService,
  MemoryLoggingRepository,
  MemoryMessageLogCache,
} from "../src/service.js";
import type { DiscordLogEvent, LogEntry, LoggingGateway } from "../src/service.js";

describe("logging", () => {
  it("recovers old deleted content from cache and never recurses into its log channel", async () => {
    const repository = new MemoryLoggingRepository();
    const cache = new MemoryMessageLogCache();
    const gateway: LoggingGateway = { sendEntries: vi.fn() };
    const service = new LoggingService(repository, gateway, cache);
    await service.subscribe("bot", "guild", "log", ["messages"]);
    await service.cacheMessage(
      {
        id: "message",
        guildId: "guild",
        channelId: "chat",
        authorId: "member",
        content: "before deletion",
        attachmentNames: [],
        createdAt: new Date(),
      },
      "bot",
    );
    const event: DiscordLogEvent = {
      type: "messageDelete",
      group: "messages",
      guildId: "guild",
      sourceChannelId: "chat",
      summary: "A message was deleted.",
      occurredAt: new Date(),
      message: {
        id: "message",
        authorId: "member",
        content: "",
        attachmentNames: [],
      },
    };
    await service.process(event, "bot");
    expect(gateway.sendEntries).toHaveBeenCalledWith("log", [
      expect.objectContaining({ oldContent: "before deletion" }),
    ]);
    await service.process({ ...event, sourceChannelId: "log", sourceBot: true }, "bot");
    expect(gateway.sendEntries).toHaveBeenCalledTimes(1);
  });

  it("reports unavailable old content and pauses a failed subscription", async () => {
    const repository = new MemoryLoggingRepository();
    const gateway: LoggingGateway = {
      sendEntries: vi.fn().mockRejectedValue(new Error("Missing Access")),
    };
    const service = new LoggingService(repository, gateway);
    await service.subscribe("bot", "guild", "log", ["messageDelete"]);
    await expect(
      service.process(
        {
          type: "messageDelete",
          group: "messages",
          guildId: "guild",
          sourceChannelId: "chat",
          summary: "deleted",
          occurredAt: new Date(),
          message: { id: "id", authorId: "member", content: "", attachmentNames: [] },
        },
        "bot",
      ),
    ).rejects.toThrow("paused");
    const config = await repository.get("bot", "guild");
    expect(config?.subscriptions[0]?.paused).toBe(true);
  });

  it("batches 1,000 entries within Discord-safe limits", () => {
    const entries: LogEntry[] = Array.from({ length: 1_000 }, (_, index) => ({
      guildId: "guild",
      type: "voiceStateUpdate",
      group: "voice",
      summary: String(index),
      occurredAt: new Date(),
      format: "compact",
      attachmentNames: [],
    }));
    const batches = batchLogEntries(entries);
    expect(batches).toHaveLength(40);
    expect(batches.every((batch) => batch.length <= 25)).toBe(true);
  });
});
