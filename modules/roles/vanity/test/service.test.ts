import { describe, expect, it } from "vitest";

import { MemoryVanityStore, VanityRewardService, matchesVanity } from "../src/index.js";
import type { VanityDiscordAdapter, VanitySchedulerAdapter } from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Discord implements VanityDiscordAdapter {
  memberPosition = 5;
  async roleGrantHierarchy(_guild: string, _member: string, ids: readonly string[]) {
    return {
      memberPosition: this.memberPosition,
      botPosition: 10,
      roles: ids.map((id) => ({ id, position: 2, managed: false })),
    };
  }
  status: string | null = null;
  roleChanges: Array<{ memberId: string; add: string[]; remove: string[] }> = [];
  thanks = 0;
  async validateRewardRole() {
    return;
  }
  async setRoles(
    _target: unknown,
    memberId: string,
    add: readonly string[],
    remove: readonly string[],
  ) {
    this.roleChanges.push({ memberId, add: [...add], remove: [...remove] });
  }
  async currentCustomStatus() {
    return this.status;
  }
  async sendThankYou() {
    this.thanks += 1;
  }
}

class Scheduler implements VanitySchedulerAdapter {
  readonly jobs: Array<{ type: string; runAt: Date; memberId: string }> = [];
  async schedule(
    _id: string,
    type: "vanity.thank-you" | "vanity.offline-expiry",
    runAt: Date,
    _target: unknown,
    memberId: string,
  ) {
    this.jobs.push({ type, runAt: new Date(runAt), memberId });
  }
}

function createService(grace = 12) {
  const store = new MemoryVanityStore();
  const discord = new Discord();
  const scheduler = new Scheduler();
  const service = new VanityRewardService(
    store,
    { presenceWorkerAvailable: async () => true },
    { maximumVanityRoles: async () => 10, maximumTagRoles: async () => 10 },
    discord,
    scheduler,
  );
  return { service, store, discord, scheduler, grace };
}

describe("vanity reward service", () => {
  it("matches decorated invite text loosely and exact text strictly", () => {
    expect(matchesVanity("discord.gg/MyServer", "/myserver", false)).toBe(true);
    expect(matchesVanity(".gg/myserver", "/myserver", false)).toBe(true);
    expect(matchesVanity("discord.gg/MyServer", "/myserver", true)).toBe(false);
  });

  it("grants, preserves briefly offline, then removes status roles after grace", async () => {
    const { service, discord, scheduler } = createService(1);
    await service.setPattern(target, "/myserver");
    await service.addRole(target, "vanity", "vanity-role");
    await service.setOfflineGrace(target, 1);
    const at = new Date("2026-01-01T00:00:00Z");
    const matched = await service.evaluatePresence(target, {
      memberId: "member",
      customStatus: "discord.gg/myserver",
      online: true,
      now: at,
    });
    expect(matched.vanityMatched).toBe(true);
    expect(discord.roleChanges.at(-1)?.add).toEqual(["vanity-role"]);

    const offline = await service.evaluatePresence(target, {
      memberId: "member",
      customStatus: null,
      online: false,
      now: new Date("2026-01-01T00:30:00Z"),
    });
    expect(offline.vanityMatched).toBe(true);
    expect(scheduler.jobs.some((job) => job.type === "vanity.offline-expiry")).toBe(true);
    await service.expireOffline(target, "member", new Date("2026-01-01T01:30:01Z"));
    expect(discord.roleChanges.at(-1)?.remove).toContain("vanity-role");
  });

  it("combines server-tag and vanity roles and caps thank-you messages", async () => {
    const { service, discord, store } = createService();
    await service.addRole(target, "tag", "tag-role");
    await service.addRole(target, "vanity", "vanity-role");
    const rule = await service.setPattern(target, "/server");
    const configured = { ...rule, vanityChannelId: "channel", vanityMessage: "thanks" };
    await store.saveRule(configured);
    discord.status = "/server";
    await service.evaluatePresence(target, {
      memberId: "member",
      customStatus: "/server",
      online: true,
    });
    await service.evaluateTag(target, "member", "guild");
    expect(discord.roleChanges.at(-1)?.add).toEqual(["vanity-role", "tag-role"]);
    const now = new Date("2026-01-01T00:00:00Z");
    expect(await service.sendThankYou(target, "member", "vanity", now)).toBe(true);
    expect(
      await service.sendThankYou(target, "member", "vanity", new Date(now.getTime() + 1)),
    ).toBe(true);
    expect(
      await service.sendThankYou(target, "member", "vanity", new Date(now.getTime() + 2)),
    ).toBe(true);
    expect(
      await service.sendThankYou(target, "member", "vanity", new Date(now.getTime() + 3)),
    ).toBe(false);
    expect(discord.thanks).toBe(3);
  });
});
