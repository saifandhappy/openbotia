import { describe, expect, it, vi } from "vitest";

import { ReskinService, validateReskinName } from "../src/index.js";

const tenant = { botId: "bot-a", guildId: "guild-a", userId: "user-a" };

describe("reskin policy", () => {
  it("never reskins moderation replies and falls back if the webhook cannot send", async () => {
    const acquire = vi.fn(async () => ({ usable: false, id: "webhook" }));
    const service = new ReskinService({ webhooks: { acquire } });
    await service.setProfile(
      tenant,
      {
        botId: tenant.botId,
        userId: "user-a",
        enabled: true,
        name: "Friendly Helper",
      },
      [],
    );
    const policy = { allowed: true, channels: "all" as const, requireAvatarApproval: false };

    expect(
      await service.prepareReply(
        {
          tenant,
          channelId: "channel-a",
          actorId: "user-a",
          moderation: true,
          entitled: true,
          staffNames: [],
        },
        policy,
      ),
    ).toBeUndefined();
    expect(acquire).not.toHaveBeenCalled();

    expect(
      await service.prepareReply(
        {
          tenant,
          channelId: "channel-a",
          actorId: "user-a",
          moderation: false,
          entitled: true,
          staffNames: [],
        },
        policy,
      ),
    ).toBeUndefined();
    expect(acquire).toHaveBeenCalledOnce();
  });

  it("rejects protected names and cross-tenant profile assignment", async () => {
    expect(() => validateReskinName("Discord Staff", [])).toThrow("protected");
    const service = new ReskinService();
    await expect(
      service.setProfile(
        tenant,
        { botId: "bot-b", userId: "user-a", enabled: true, name: "Helper" },
        [],
      ),
    ).rejects.toThrow("boundary");
  });
});
