import { describe, expect, it, vi } from "vitest";

import {
  MemoryUtilityRepository,
  UtilityService,
  parseReminderWhen,
  safeCalculate,
  validateEmojiSource,
} from "../src/service.js";
import type { UtilityGateway, UtilityScheduler } from "../src/service.js";

describe("utility", () => {
  it("creates owner-scoped persistent reminders and schedules delivery", async () => {
    const repository = new MemoryUtilityRepository();
    const scheduler: UtilityScheduler = { schedule: vi.fn() };
    const gateway: UtilityGateway = { deliverReminder: vi.fn() };
    const service = new UtilityService(
      repository,
      gateway,
      scheduler,
      () => new Date("2026-01-01T00:00:00Z"),
    );
    const reminder = await service.createReminder({
      botId: "bot",
      guildId: "guild",
      ownerId: "member",
      when: "1d12h",
      text: "review",
    });
    expect(reminder.runAt.toISOString()).toBe("2026-01-02T12:00:00.000Z");
    expect(scheduler.schedule).toHaveBeenCalledWith(
      `reminder:${reminder.id}`,
      reminder.runAt,
      expect.objectContaining({ ownerId: "member" }),
    );
  });

  it("parses an IANA-zone wall time and rejects past or invalid dates", () => {
    const due = parseReminderWhen(
      "2026-01-15 10:30",
      new Date("2026-01-01T00:00:00Z"),
      "America/Los_Angeles",
    );
    expect(due.toISOString()).toBe("2026-01-15T18:30:00.000Z");
    expect(() => parseReminderWhen("tomorrow", new Date(), "UTC")).toThrow("Use a duration");
    expect(() => parseReminderWhen("2020-01-01T00:00Z", new Date(), "UTC")).toThrow("future");
  });

  it("uses a bounded parser rather than executing calculator input", () => {
    expect(safeCalculate("2 + 3 * (4 - 1)")).toBe(11);
    expect(safeCalculate("2 ** 10")).toBe(1024);
    expect(() => safeCalculate("process.exit(0)")).toThrow("does not allow");
    expect(() => safeCalculate("1 / 0")).toThrow("Division by zero");
    expect(() => safeCalculate("2 ** 101")).toThrow("limited to 100");
  });

  it("rejects unsafe emoji sources and reopens only watched threads", async () => {
    expect(() =>
      validateEmojiSource({
        name: "valid_name",
        url: "http://example.test/a.png",
        bytes: 100,
        contentType: "image/png",
      }),
    ).toThrow("HTTPS");
    const repository = new MemoryUtilityRepository();
    await repository.watchThread({
      botId: "bot",
      guildId: "guild",
      threadId: "thread",
      creatorId: "owner",
      watchedAt: new Date(),
    });
    const gateway: UtilityGateway = {
      deliverReminder: vi.fn(),
      setThreadArchived: vi.fn(),
    };
    const service = new UtilityService(repository, gateway);
    expect(await service.onThreadArchived("bot", "guild", "thread")).toBe(true);
    expect(gateway.setThreadArchived).toHaveBeenCalledWith("guild", "thread", false);
    expect(await service.onThreadArchived("bot", "guild", "other")).toBe(false);
  });
});
