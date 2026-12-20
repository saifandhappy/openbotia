import { describe, expect, it } from "vitest";

import {
  DEFAULT_INVITE_CONFIGURATION,
  InviteTrackingService,
  MemoryInviteStore,
} from "../src/index.js";
import type { InviteDiscordAdapter, InviteSnapshot } from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Discord implements InviteDiscordAdapter {
  memberPosition = 5;
  async roleGrantHierarchy(_guild: string, _member: string, ids: readonly string[]) {
    return {
      memberPosition: this.memberPosition,
      botPosition: 10,
      roles: ids.map((id) => ({ id, position: 2, managed: false })),
    };
  }
  invites: InviteSnapshot[] = [];
  roleChanges: Array<{ memberId: string; add: string[]; remove: string[] }> = [];
  async listInvites() {
    return this.invites.map((invite) => ({
      ...invite,
      expiresAt: invite.expiresAt ? new Date(invite.expiresAt) : null,
    }));
  }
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
}

function createService() {
  const store = new MemoryInviteStore();
  const discord = new Discord();
  const service = new InviteTrackingService(
    store,
    { read: async () => ({ ...DEFAULT_INVITE_CONFIGURATION, enabled: true }) },
    discord,
    { maximumRewards: async () => 10 },
  );
  return { store, discord, service };
}

describe("invite tracking service", () => {
  it("attributes a normal and a single-use invite, then reduces net on leave", async () => {
    const { store, discord, service } = createService();
    const old: InviteSnapshot = {
      code: "abc",
      inviterId: "inviter",
      uses: 0,
      maxUses: null,
      expiresAt: null,
    };
    await store.saveSnapshots(target, [old]);
    discord.invites = [{ ...old, uses: 1 }];
    const first = await service.memberJoined(target, {
      memberId: "member",
      accountCreatedAt: new Date("2025-01-01T00:00:00Z"),
      joinedAt: new Date("2026-01-01T00:00:00Z"),
    });
    expect(first.source).toBe("invite");
    expect(first.inviterId).toBe("inviter");

    const oneUse: InviteSnapshot = {
      code: "single",
      inviterId: "inviter",
      uses: 0,
      maxUses: 1,
      expiresAt: null,
    };
    await store.saveSnapshots(target, [oneUse]);
    discord.invites = [];
    const second = await service.memberJoined(target, {
      memberId: "member-2",
      accountCreatedAt: new Date("2025-01-01T00:00:00Z"),
      joinedAt: new Date("2026-01-01T00:00:00Z"),
    });
    expect(second.inviteCode).toBe("single");

    await service.memberLeft(target, "member");
    expect((await service.totals(target, "inviter")).net).toBe(1);
  });

  it("marks uncertain joins, detects fake accounts and syncs reward roles", async () => {
    const { store, discord, service } = createService();
    const before: InviteSnapshot[] = [
      { code: "a", inviterId: "one", uses: 0, maxUses: null, expiresAt: null },
      { code: "b", inviterId: "two", uses: 0, maxUses: null, expiresAt: null },
    ];
    await store.saveSnapshots(target, before);
    discord.invites = before.map((invite) => ({ ...invite, uses: 1 }));
    const join = await service.memberJoined(target, {
      memberId: "young",
      accountCreatedAt: new Date("2025-12-31T00:00:00Z"),
      joinedAt: new Date("2026-01-01T00:00:00Z"),
    });
    expect(join.source).toBe("uncertain");
    expect(join.fake).toBe(true);

    await service.addReward(target, { threshold: 1, roleId: "reward" });
    await service.bonus(target, "one", 1);
    expect(discord.roleChanges.at(-1)).toEqual({
      memberId: "one",
      add: ["reward"],
      remove: [],
    });
  });
});
