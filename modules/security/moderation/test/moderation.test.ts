import { describe, expect, it, vi } from "vitest";

import { moderationManifest } from "../src/index.js";
import {
  assertCanModerate,
  MemoryModerationRepository,
  ModerationService,
  selectPurgeMessages,
  validateTimeout,
} from "../src/service.js";
import type { ModerationGateway } from "../src/service.js";

function gateway(): ModerationGateway {
  return {
    ban: vi.fn(),
    unban: vi.fn(),
    kick: vi.fn(),
    timeout: vi.fn(),
    applyJail: vi.fn().mockResolvedValue(["role-a", "role-b"]),
    restoreJail: vi.fn(),
    listMessages: vi.fn().mockResolvedValue([]),
    deleteMessages: vi.fn().mockResolvedValue(0),
    setChannelLocked: vi.fn(),
  };
}

describe("moderation", () => {
  it.each([
    { targetRank: 5 },
    { targetRank: 7 },
    { botRank: 1 },
    { actorRank: Number.NaN },
    { isGuildMember: false },
    { targetId: "other" },
    { actorId: "other" },
    { botId: "other" },
  ])("blocks kicks and every ban variant before a Discord write for %o", async (override) => {
    const discord = gateway();
    const service = new ModerationService({
      repository: new MemoryModerationRepository(),
      gateway: discord,
    });
    const scope = { botId: "bot", guildId: "guild", moderatorId: "mod" };
    const authority = {
      actorId: "mod",
      botId: "bot",
      ownerId: "owner",
      targetId: "target",
      actorRank: 5,
      targetRank: 1,
      botRank: 9,
      isGuildMember: true,
      ...override,
    };
    for (const action of ["kick", "ban", "softBan"] as const) {
      await expect(service[action](scope, "target", "spam", authority)).rejects.toThrow(
        /authority|hierarchy/u,
      );
    }
    await expect(service.hardBan(scope, "target", "spam", authority, true)).rejects.toThrow(
      /authority|hierarchy/u,
    );
    expect(discord.ban).not.toHaveBeenCalled();
    expect(discord.kick).not.toHaveBeenCalled();
  });

  it("refuses hierarchy violations before calling Discord", async () => {
    const discord = gateway();
    const service = new ModerationService({
      repository: new MemoryModerationRepository(),
      gateway: discord,
    });
    await expect(
      service.kick({ botId: "bot", guildId: "guild", moderatorId: "mod" }, "target", "spam", {
        actorId: "mod",
        targetId: "target",
        ownerId: "owner",
        botId: "bot",
        actorRank: 2,
        targetRank: 3,
        botRank: 4,
        isGuildMember: true,
      }),
    ).rejects.toThrow("role hierarchy");
    expect(discord.kick).not.toHaveBeenCalled();
  });

  it("numbers cases per guild and round-trips jail roles", async () => {
    const discord = gateway();
    const service = new ModerationService({
      repository: new MemoryModerationRepository(),
      gateway: discord,
      jailRoleId: "jailed",
      protectedRoleIds: ["booster"],
    });
    const scope = { botId: "bot", guildId: "guild", moderatorId: "mod" };
    const authority = {
      actorId: "mod",
      targetId: "member",
      ownerId: "owner",
      botId: "bot",
      actorRank: 5,
      targetRank: 2,
      botRank: 6,
      isGuildMember: true,
    };
    const first = await service.jail(scope, "member", "review", authority);
    const second = await service.warn(scope, "member", "second warning", authority);
    await service.unjail(scope, "member", "resolved");

    expect(first.number).toBe(1);
    expect(second.number).toBe(2);
    expect(discord.applyJail).toHaveBeenCalledWith("guild", "member", "jailed", ["booster"]);
    expect(discord.restoreJail).toHaveBeenCalledWith("guild", "member", "jailed", [
      "role-a",
      "role-b",
    ]);
  });

  it("caps purge and always skips pinned messages by default", () => {
    const messages = [
      {
        id: "pinned",
        authorId: "a",
        content: "x",
        pinned: true,
        bot: false,
        attachmentCount: 0,
        createdAt: new Date(),
      },
      {
        id: "link",
        authorId: "a",
        content: "https://example.test",
        pinned: false,
        bot: false,
        attachmentCount: 0,
        createdAt: new Date(),
      },
      {
        id: "text",
        authorId: "b",
        content: "hello",
        pinned: false,
        bot: false,
        attachmentCount: 0,
        createdAt: new Date(),
      },
    ];
    expect(selectPurgeMessages(messages, 2).map((message) => message.id)).toEqual(["link", "text"]);
    expect(
      selectPurgeMessages(messages, 2, { authorId: "a", includesPinned: true }).map(
        (message) => message.id,
      ),
    ).toEqual(["pinned", "link"]);
    expect(() => selectPurgeMessages(messages, 1001)).toThrow("between 1 and 1000");
  });

  it("enforces the timeout ceiling and exposes a guild event", () => {
    expect(validateTimeout(28 * 24 * 60 * 60 * 1_000)).toBeTruthy();
    expect(() => validateTimeout(28 * 24 * 60 * 60 * 1_000 + 1)).toThrow("28 days");
    expect(moderationManifest.events?.map((event) => event.name)).toContain("guildBanRemove");
    expect(() =>
      assertCanModerate({
        actorId: "owner",
        targetId: "owner",
        ownerId: "owner",
        botId: "bot",
        actorRank: 100,
        targetRank: 100,
        botRank: 99,
        isGuildMember: true,
      }),
    ).toThrow("themselves");
  });
});
