import { describe, expect, it, vi } from "vitest";

import {
  AutoRoleService,
  entryApplies,
  MemoryAutoRoleRepository,
  roleIsSafe,
} from "../src/service.js";
import type { AutoRoleGateway, AutoRoleScheduler } from "../src/service.js";

describe("auto roles", () => {
  it("refuses dangerous, managed and too-high roles", async () => {
    const gateway: AutoRoleGateway = {
      role: vi.fn().mockResolvedValue({
        id: "role",
        rank: 3,
        managed: false,
        permissions: ["administrator"],
      }),
      botTopRoleRank: vi.fn().mockResolvedValue(10),
      addRoles: vi.fn(),
    };
    const service = new AutoRoleService(new MemoryAutoRoleRepository(), gateway);
    expect(roleIsSafe({ id: "safe", rank: 1, managed: false, permissions: [] }, 5)).toBe(true);
    await expect(service.add("bot", "guild", "role", "all", 0, 10)).rejects.toThrow("Dangerous");
  });

  it("assigns human and all roles to humans and schedules delayed roles", async () => {
    const repository = new MemoryAutoRoleRepository();
    repository.save({
      botId: "bot",
      guildId: "guild",
      roles: [
        { roleId: "all", filter: "all", delayMs: 0, paused: false },
        { roleId: "human", filter: "humans", delayMs: 0, paused: false },
        { roleId: "bot", filter: "bots", delayMs: 0, paused: false },
        { roleId: "later", filter: "humans", delayMs: 60_000, paused: false },
      ],
      waitForVerification: true,
      stickyRolesEnabled: false,
      stickyIgnoredRoleIds: [],
      mandatoryRestoredRoleIds: [],
    });
    const gateway: AutoRoleGateway = {
      role: vi.fn().mockImplementation(async (id: string) => ({
        id,
        rank: 1,
        managed: false,
        permissions: [],
      })),
      botTopRoleRank: vi.fn().mockResolvedValue(10),
      addRoles: vi.fn(),
    };
    const scheduler: AutoRoleScheduler = { schedule: vi.fn() };
    const service = new AutoRoleService(repository, gateway, scheduler);
    const assigned = await service.onJoin("bot", {
      guildId: "guild",
      memberId: "member",
      isBot: false,
      verified: true,
      occurredAt: new Date(),
    });
    expect(assigned).toEqual(["all", "human"]);
    expect(gateway.addRoles).toHaveBeenCalledWith("guild", "member", ["all", "human"]);
    expect(scheduler.schedule).toHaveBeenCalledTimes(1);
    expect(entryApplies({ roleId: "x", filter: "bots", delayMs: 0, paused: false }, false)).toBe(
      false,
    );
  });

  it("restores an unexpired sticky snapshot and never assigns delayed roles without a scheduler", async () => {
    const repository = new MemoryAutoRoleRepository();
    await repository.save({
      botId: "bot",
      guildId: "guild",
      roles: [{ roleId: "later", filter: "all", delayMs: 1000, paused: false }],
      waitForVerification: false,
      stickyRolesEnabled: true,
      stickyIgnoredRoleIds: ["ignored"],
      mandatoryRestoredRoleIds: [],
    });
    await repository.rememberMember({
      botId: "bot",
      guildId: "guild",
      memberId: "member",
      roleIds: ["previous", "ignored"],
      expiresAt: new Date(Date.now() + 10_000),
    });
    const gateway: AutoRoleGateway = {
      role: vi.fn().mockImplementation(async (id: string) => ({
        id,
        rank: 1,
        managed: false,
        permissions: [],
      })),
      botTopRoleRank: vi.fn().mockResolvedValue(10),
      addRoles: vi.fn(),
    };
    const service = new AutoRoleService(repository, gateway);
    await expect(
      service.onJoin("bot", {
        guildId: "guild",
        memberId: "member",
        isBot: false,
        verified: true,
        occurredAt: new Date(),
      }),
    ).rejects.toThrow("persistent job scheduler");
    expect(gateway.addRoles).not.toHaveBeenCalled();
  });

  it("restores mandatory punishment roles even when sticky roles are disabled", async () => {
    const repository = new MemoryAutoRoleRepository();
    await repository.save({
      botId: "bot",
      guildId: "guild",
      roles: [],
      waitForVerification: false,
      stickyRolesEnabled: false,
      stickyIgnoredRoleIds: [],
      mandatoryRestoredRoleIds: ["jailed"],
    });
    const gateway: AutoRoleGateway = {
      role: vi.fn().mockImplementation(async (id: string) => ({
        id,
        rank: 1,
        managed: false,
        permissions: [],
      })),
      botTopRoleRank: vi.fn().mockResolvedValue(10),
      addRoles: vi.fn(),
    };
    const service = new AutoRoleService(repository, gateway);
    await service.onLeave("bot", "guild", "member", ["jailed", "ordinary"]);
    const restored = await service.onJoin("bot", {
      guildId: "guild",
      memberId: "member",
      isBot: false,
      verified: false,
      occurredAt: new Date(),
    });
    expect(restored).toEqual(["jailed"]);
    expect(gateway.addRoles).toHaveBeenCalledWith("guild", "member", ["jailed"]);
  });
});
