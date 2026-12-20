import { describe, expect, it, vi } from "vitest";

import {
  groupJoinBurst,
  MemorySystemMessageRepository,
  SystemMessageService,
} from "../src/service.js";
import type {
  MemberSystemEvent,
  ScheduledSystemDeletion,
  SystemMessageGateway,
} from "../src/service.js";

const event: MemberSystemEvent = {
  kind: "join",
  botId: "bot",
  guildId: "guild",
  guildName: "Example",
  memberId: "member",
  memberName: "Member",
  isBot: false,
  verified: true,
  memberCount: 10,
  boostCount: 0,
  boostTier: 0,
  occurredAt: new Date("2026-01-01T00:00:00Z"),
  raidActive: false,
};

describe("system messages", () => {
  it("renders the same variables for preview and real delivery and scopes mentions", async () => {
    const repository = new MemorySystemMessageRepository();
    await repository.save({
      botId: "bot",
      guildId: "guild",
      routes: [
        {
          kind: "welcome",
          channelId: "welcome",
          script: "Hello {user.mention} in {guild.name}",
          enabled: true,
        },
      ],
      pingOnJoin: [],
      welcomeBots: false,
      waitForVerification: true,
      maximumDmScriptLength: 2000,
    });
    const gateway: SystemMessageGateway = {
      sendChannel: vi.fn().mockResolvedValue({ id: "message" }),
      sendDm: vi.fn(),
    };
    const service = new SystemMessageService(repository, gateway);
    const preview = await service.preview("welcome", event);
    await service.process(event);
    expect(preview?.content).toBe("Hello <@member> in Example");
    expect(gateway.sendChannel).toHaveBeenCalledWith(
      "welcome",
      expect.objectContaining({ content: preview?.content }),
      ["user:member"],
    );
  });

  it("suppresses delivery during raids and before verification", async () => {
    const repository = new MemorySystemMessageRepository();
    const gateway: SystemMessageGateway = {
      sendChannel: vi.fn().mockResolvedValue({ id: "message" }),
      sendDm: vi.fn(),
    };
    const service = new SystemMessageService(repository, gateway);
    expect(await service.process({ ...event, raidActive: true })).toMatchObject({
      sent: 0,
      suppressed: "raid",
    });
    expect(await service.process({ ...event, verified: false })).toMatchObject({
      sent: 0,
      suppressed: "verification",
    });
  });

  it("requires persistent scheduling before sending self-destruct or ping messages", async () => {
    const repository = new MemorySystemMessageRepository();
    await repository.save({
      botId: "bot",
      guildId: "guild",
      routes: [
        {
          kind: "welcome",
          channelId: "welcome",
          script: "Welcome {user.mention}",
          enabled: true,
          selfDestructSeconds: 5,
        },
      ],
      pingOnJoin: [],
      welcomeBots: false,
      waitForVerification: true,
      maximumDmScriptLength: 2000,
    });
    const gateway: SystemMessageGateway = {
      sendChannel: vi.fn().mockResolvedValue({ id: "message" }),
      sendDm: vi.fn(),
    };
    const service = new SystemMessageService(repository, gateway);
    await expect(service.process(event)).rejects.toThrow("persistent deletion scheduler");
    expect(gateway.sendChannel).not.toHaveBeenCalled();

    const scheduler: ScheduledSystemDeletion = { schedule: vi.fn() };
    await new SystemMessageService(repository, gateway, scheduler).process(event);
    expect(scheduler.schedule).toHaveBeenCalled();
  });

  it("groups 50 joins into one bounded burst instead of implying 50 deliveries", () => {
    const joins = Array.from({ length: 50 }, (_, index) => ({
      memberId: String(index),
      memberName: `member-${index}`,
      occurredAt: new Date(index * 20),
    }));
    expect(groupJoinBurst(joins, 5_000)).toHaveLength(1);
    expect(groupJoinBurst(joins, 5_000)[0]).toHaveLength(50);
  });

  it("caps individual event delivery during a real 50-member join burst", async () => {
    const repository = new MemorySystemMessageRepository();
    await repository.save({
      botId: "bot",
      guildId: "guild",
      routes: [
        { kind: "welcome", channelId: "welcome", script: "Welcome {user.mention}", enabled: true },
      ],
      pingOnJoin: [],
      welcomeBots: false,
      waitForVerification: false,
      maximumDmScriptLength: 2_000,
    });
    const gateway: SystemMessageGateway = {
      sendChannel: vi.fn().mockResolvedValue({ id: "message" }),
      sendDm: vi.fn(),
    };
    const service = new SystemMessageService(repository, gateway);
    for (let index = 0; index < 50; index += 1) {
      await service.process({
        ...event,
        memberId: String(index),
        occurredAt: new Date(index * 20),
      });
    }
    expect(gateway.sendChannel).toHaveBeenCalledTimes(5);
  });
});
