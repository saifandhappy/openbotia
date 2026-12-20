import { describe, expect, it } from "vitest";

import {
  DEFAULT_LEVEL_CONFIGURATION,
  LevelService,
  MemoryLevelStore,
  levelForXp,
  xpAtLevel,
} from "../src/index.js";
import type {
  LevelAnnouncementAdapter,
  LevelConfiguration,
  LevelConfigurationAdapter,
  LevelLimitAdapter,
  LevelRoleAdapter,
} from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Roles implements LevelRoleAdapter {
  memberPosition = 5;
  async roleGrantHierarchy(_guild: string, _member: string, ids: readonly string[]) {
    return {
      memberPosition: this.memberPosition,
      botPosition: 10,
      roles: ids.map((id) => ({ id, position: 2, managed: false })),
    };
  }
  added: string[] = [];
  removed: string[] = [];
  async validateRewardRole() {
    return;
  }
  async setRoles(
    _target: unknown,
    _memberId: string,
    add: readonly string[],
    remove: readonly string[],
  ) {
    this.added = [...add];
    this.removed = [...remove];
  }
}

class Announcements implements LevelAnnouncementAdapter {
  readonly sent: Array<{ memberId: string; level: number }> = [];
  async announceLevelUp(_target: unknown, memberId: string, level: number) {
    this.sent.push({ memberId, level });
  }
}

class Configuration implements LevelConfigurationAdapter {
  value: LevelConfiguration = {
    ...DEFAULT_LEVEL_CONFIGURATION,
    messageMinimum: 100,
    messageMaximum: 100,
  };
  async read() {
    return { ...this.value };
  }
}

const limits: LevelLimitAdapter = {
  maximumRewards: async () => 20,
  maximumModifiers: async () => 20,
};

describe("levels service", () => {
  it("honours cooldowns, awards XP once, and applies a level reward on flush", async () => {
    const store = new MemoryLevelStore();
    const roles = new Roles();
    const announcements = new Announcements();
    const configuration = new Configuration();
    const service = new LevelService(store, configuration, roles, announcements, limits, {
      betweenInclusive: (minimum) => minimum,
    });
    await service.addReward(target, { level: 1, roleId: "role-1" });

    const at = new Date("2026-01-01T00:00:00.000Z");
    const first = await service.recordMessage(target, {
      memberId: "member",
      channelId: "channel",
      roleIds: [],
      content: "hello",
      occurredAt: at,
    });
    const duplicate = await service.recordMessage(target, {
      memberId: "member",
      channelId: "channel",
      roleIds: [],
      content: "hello again",
      occurredAt: new Date(at.getTime() + 1_000),
    });

    expect(first?.awarded).toBe(100);
    expect(first?.level).toBe(1);
    expect(duplicate).toBeUndefined();
    await expect(service.flush(target)).resolves.toBe(1);
    expect(roles.added).toEqual(["role-1"]);
    expect(announcements.sent).toEqual([{ memberId: "member", level: 1 }]);
  });

  it("supports non-stacking rewards and caps eligible voice XP", async () => {
    const store = new MemoryLevelStore();
    const roles = new Roles();
    const announcements = new Announcements();
    const configuration = new Configuration();
    configuration.value.stackRewards = false;
    configuration.value.voiceSessionCap = 10;
    const service = new LevelService(store, configuration, roles, announcements, limits);
    await service.addReward(target, { level: 1, roleId: "low" });
    await service.addReward(target, { level: 2, roleId: "high" });
    await service.setLevel(target, "member", 2);
    await service.flush(target);
    expect(roles.added).toEqual(["high"]);
    expect(roles.removed).toEqual(["low"]);

    const voice = await service.recordVoice(target, {
      memberId: "voice",
      elapsedMinutes: 10,
      deafened: false,
      otherNonBotMembers: 1,
      inAfkChannel: false,
      sessionXp: 7,
    });
    expect(voice?.awarded).toBe(3);
    expect(levelForXp(xpAtLevel(3))).toBe(3);
  });
});
