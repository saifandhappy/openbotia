import { describe, expect, it } from "vitest";

import { MemoryRolePanelStore, RolePanelService } from "../src/index.js";
import type { RolePanelDiscordAdapter } from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Discord implements RolePanelDiscordAdapter {
  memberPosition = 5;
  async roleGrantHierarchy(_guild: string, _member: string, ids: readonly string[]) {
    return {
      memberPosition: this.memberPosition,
      botPosition: 10,
      roles: ids.map((id) => ({ id, position: 2, managed: false })),
    };
  }
  dangerous = new Set<string>();
  roles = new Map<string, string[]>([["member", ["old"]]]);
  screening = true;
  reactionsRemoved: string[] = [];
  lastChange: { add: readonly string[]; remove: readonly string[] } | undefined;
  async validateSelfAssignableRole(_target: unknown, roleId: string) {
    if (this.dangerous.has(roleId)) {
      throw new Error("dangerous role");
    }
  }
  async memberRoleIds(_target: unknown, memberId: string) {
    return [...(this.roles.get(memberId) ?? [])];
  }
  async passedScreening() {
    return this.screening;
  }
  async applyRoles(
    _target: unknown,
    memberId: string,
    add: readonly string[],
    remove: readonly string[],
  ) {
    const roles = new Set(this.roles.get(memberId) ?? []);
    add.forEach((role) => roles.add(role));
    remove.forEach((role) => roles.delete(role));
    this.roles.set(memberId, [...roles]);
    this.lastChange = { add, remove };
  }
  async addBotReaction() {
    return;
  }
  async removeMemberReaction(_target: unknown, _channel: string, _message: string, emoji: string) {
    this.reactionsRemoved.push(emoji);
  }
  async attachButton() {
    return;
  }
  async refreshMenu() {
    return;
  }
}

function createService(limit = 20) {
  const discord = new Discord();
  const service = new RolePanelService(new MemoryRolePanelStore(), discord, {
    maximumReactionBindings: async () => limit,
    maximumComponentBindings: async () => limit,
  });
  return { discord, service };
}

describe("role panel service", () => {
  it.each([1, 2, Number.NaN])("blocks self-promotion at member position %s", async (position) => {
    const { discord, service } = createService();
    const button = await service.addButton(target, {
      channelId: "channel",
      messageId: "message",
      roleId: "promoted",
      label: "Toggle",
    });
    discord.memberPosition = position;
    await expect(
      service.handleButton(target, { memberId: "member", componentId: button.componentId ?? "" }),
    ).rejects.toThrow("role hierarchy");
    expect(discord.lastChange).toBeUndefined();
  });

  it("refuses dangerous roles and pauses newest bindings over the limit", async () => {
    const { service, discord } = createService(1);
    discord.dangerous.add("admin");
    await expect(
      service.addReaction(target, {
        channelId: "channel",
        messageId: "message",
        emoji: "1",
        roleId: "admin",
      }),
    ).rejects.toThrow("dangerous");
    const first = await service.addReaction(target, {
      channelId: "channel",
      messageId: "message",
      emoji: "1",
      roleId: "safe",
    });
    const second = await service.addReaction(target, {
      channelId: "channel",
      messageId: "message",
      emoji: "2",
      roleId: "safe-2",
    });
    expect(first.status).toBe("active");
    expect(second.status).toBe("paused");
  });

  it("implements unique mode, verifies gates and toggles durable buttons", async () => {
    const { service, discord } = createService();
    const one = await service.addReaction(target, {
      channelId: "channel",
      messageId: "message",
      emoji: "1️⃣",
      roleId: "one",
    });
    const two = await service.addReaction(target, {
      channelId: "channel",
      messageId: "message",
      emoji: "2️⃣",
      roleId: "two",
    });
    await service.setMode(target, "message", "unique");
    discord.roles.set("member", ["old", one.roleId]);
    await service.setGate(target, "message", {
      requiredRoleIds: ["old"],
      deniedRoleIds: [],
    });
    await service.handleReaction(target, {
      memberId: "member",
      channelId: "channel",
      messageId: "message",
      emoji: two.emoji ?? "",
      added: true,
    });
    expect(discord.roles.get("member")).toEqual(["old", "two"]);
    expect(discord.reactionsRemoved).toContain(one.emoji);

    const button = await service.addButton(target, {
      channelId: "channel",
      messageId: "button-message",
      roleId: "button",
      label: "Toggle",
    });
    await service.handleButton(target, {
      memberId: "member",
      componentId: button.componentId ?? "",
    });
    expect(discord.roles.get("member")).toContain("button");
    await service.handleButton(target, {
      memberId: "member",
      componentId: button.componentId ?? "",
    });
    expect(discord.roles.get("member")).not.toContain("button");
  });
});
