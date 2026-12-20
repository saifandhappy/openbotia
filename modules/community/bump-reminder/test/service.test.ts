import { describe, expect, it } from "vitest";

import {
  BumpReminderService,
  DEFAULT_BUMP_CONFIGURATION,
  MemoryBumpStore,
  MetadataBumpMatcher,
} from "../src/index.js";
import type { BumpDiscordAdapter, BumpSchedulerAdapter } from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Scheduler implements BumpSchedulerAdapter {
  jobs = new Map<string, { runAt: Date; generation: number }>();
  async schedule(id: string, runAt: Date, generation: number) {
    this.jobs.set(id, { runAt: new Date(runAt), generation });
  }
}

class Discord implements BumpDiscordAdapter {
  thanks = 0;
  reminders = 0;
  locks: boolean[] = [];
  async sendThankYou() {
    this.thanks += 1;
  }
  async sendReminder() {
    this.reminders += 1;
  }
  async setChannelLocked(_target: unknown, _channel: string, locked: boolean) {
    this.locks.push(locked);
  }
  async cleanOtherMessages() {
    return;
  }
}

function createService(enabled = true) {
  const store = new MemoryBumpStore();
  const scheduler = new Scheduler();
  const discord = new Discord();
  const service = new BumpReminderService(
    store,
    {
      read: async () => ({
        ...DEFAULT_BUMP_CONFIGURATION,
        enabled,
        autoLock: true,
      }),
    },
    new MetadataBumpMatcher(),
    scheduler,
    discord,
  );
  return { service, scheduler, discord, store };
}

describe("bump reminder service", () => {
  it("matches provider metadata, schedules two hours out and records the bumper", async () => {
    const { service, scheduler, discord } = createService();
    const at = new Date("2026-01-01T00:00:00Z");
    const state = await service.handleSuccessMessage(target, {
      applicationId: "302050872383242240",
      interactionCommand: "bump",
      interactionUserId: "member",
      channelId: "bump-channel",
      success: true,
      occurredAt: at,
    });
    expect(state?.pendingRunAt?.toISOString()).toBe("2026-01-01T02:00:00.000Z");
    expect([...scheduler.jobs.values()][0]?.generation).toBe(1);
    expect(discord.thanks).toBe(1);
    expect(discord.locks).toEqual([true]);
  });

  it("does nothing for failed/unrelated messages and rejects stale reminder generations", async () => {
    const { service, scheduler, discord } = createService();
    await expect(
      service.handleSuccessMessage(target, {
        applicationId: "other",
        interactionCommand: "bump",
        interactionUserId: "member",
        channelId: "bump-channel",
        success: true,
      }),
    ).resolves.toBeUndefined();

    const first = await service.handleSuccessMessage(target, {
      applicationId: "302050872383242240",
      interactionCommand: "bump",
      interactionUserId: "member",
      channelId: "bump-channel",
      success: true,
    });
    const second = await service.handleSuccessMessage(target, {
      applicationId: "302050872383242240",
      interactionCommand: "bump",
      interactionUserId: "other",
      channelId: "bump-channel",
      success: true,
    });
    expect(first?.generation).toBe(1);
    expect(second?.generation).toBe(2);
    expect(scheduler.jobs.size).toBe(1);
    await expect(service.fireReminder(target, 1)).resolves.toBe(false);
    await expect(service.fireReminder(target, 2)).resolves.toBe(true);
    expect(discord.reminders).toBe(1);
    expect(discord.locks.at(-1)).toBe(false);
  });
});
