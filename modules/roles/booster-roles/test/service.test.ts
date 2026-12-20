import { describe, expect, it } from "vitest";

import {
  BoosterRoleService,
  DEFAULT_BOOSTER_CONFIGURATION,
  MemoryBoosterRoleStore,
} from "../src/index.js";
import type { BoosterRoleDiscordAdapter } from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Discord implements BoosterRoleDiscordAdapter {
  memberPosition = 5;
  async roleGrantHierarchy(_guild: string, _member: string, ids: readonly string[]) {
    return {
      memberPosition: this.memberPosition,
      botPosition: 10,
      roles: ids.map((id) => ({ id, position: 2, managed: false })),
    };
  }
  boosters = new Set(["boosting"]);
  roleAssignments: Array<{ member: string; role: string; assigned: boolean }> = [];
  deletes: string[] = [];
  resets = 0;
  nextRole = 0;
  async isBoosting(_target: unknown, memberId: string) {
    return this.boosters.has(memberId);
  }
  async roleCount() {
    return 20;
  }
  async createCosmeticRole() {
    this.nextRole += 1;
    return `role-${this.nextRole}`;
  }
  async styleRole() {
    return;
  }
  async resetPermissions() {
    this.resets += 1;
  }
  async assignRole(_target: unknown, memberId: string, roleId: string, assigned: boolean) {
    this.roleAssignments.push({ member: memberId, role: roleId, assigned });
  }
  async deleteRole(_target: unknown, roleId: string) {
    this.deletes.push(roleId);
  }
  async validateAsset(_target: unknown, source: string) {
    return `asset:${source}`;
  }
}

function createService(maximumShares = 2) {
  const discord = new Discord();
  const store = new MemoryBoosterRoleStore();
  const service = new BoosterRoleService(
    store,
    {
      read: async () => ({
        ...DEFAULT_BOOSTER_CONFIGURATION,
        enabled: true,
        maximumShares,
        graceHours: 1,
      }),
    },
    { maximumRoles: async () => 50, maximumShares: async () => 10 },
    discord,
  );
  return { discord, store, service };
}

describe("booster role service", () => {
  it("refuses non-boosters and creates a permissionless role for a booster", async () => {
    const { service, discord } = createService();
    await expect(service.create(target, "regular", "Colour")).rejects.toThrow("boosters");
    const role = await service.create(target, "boosting", "Colour", "#5865f2");
    expect(role.colours).toEqual(["#5865f2"]);
    expect(discord.resets).toBe(1);
    expect(discord.roleAssignments).toEqual([
      { member: "boosting", role: role.roleId, assigned: true },
    ]);
  });

  it("enforces share caps and removes role plus shares after grace", async () => {
    const { service, discord } = createService(1);
    const role = await service.create(target, "boosting", "Colour");
    await service.share(target, "boosting", "friend");
    await expect(service.share(target, "boosting", "other")).rejects.toThrow("limit");
    const at = new Date("2026-01-01T00:00:00Z");
    await service.updateBoostState(target, "boosting", false, at);
    discord.boosters.delete("boosting");
    expect(await service.cleanExpired(target, new Date("2026-01-01T00:59:59Z"))).toBe(0);
    expect(await service.cleanExpired(target, new Date("2026-01-01T01:00:01Z"))).toBe(1);
    expect(discord.deletes).toEqual([role.roleId]);
    expect(
      discord.roleAssignments
        .filter((change) => change.assigned === false)
        .map((change) => change.member),
    ).toContain("friend");
  });
});
