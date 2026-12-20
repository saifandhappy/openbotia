import { describe, expect, it } from "vitest";

import { AiTenantBoundaryError } from "@openbotia/ai";

import { WhiteLabelService } from "../src/index.js";

describe("white-label tenant isolation", () => {
  it("stays disabled by default and never accepts a plaintext token field", async () => {
    await expect(
      new WhiteLabelService().register(
        "owner-a",
        "123456",
        {
          ciphertext: "encrypted-value-not-a-real-secret",
          keyVersion: "v1",
          fingerprint: "sha256:abcd",
        },
        [],
      ),
    ).rejects.toThrow("disabled");
  });

  it("separates owners, allowlists, and per-tenant rate-limit buckets", async () => {
    const service = new WhiteLabelService({
      enabled: true,
      now: () => new Date("2026-12-19T00:00:00.000Z"),
    });
    const first = await service.register(
      "owner-a",
      "123456",
      {
        ciphertext: "encrypted-value-not-a-real-secret",
        keyVersion: "v1",
        fingerprint: "sha256:abcd",
      },
      ["guild-a"],
    );
    const second = await service.register(
      "owner-b",
      "234567",
      {
        ciphertext: "different-encrypted-value-not-secret",
        keyVersion: "v1",
        fingerprint: "sha256:efgh",
      },
      ["guild-a"],
    );

    expect(await service.mayServe(first.id, "guild-a")).toBe(true);
    expect(await service.mayServe(first.id, "guild-b")).toBe(false);
    await expect(service.publicView("owner-b", first.id)).rejects.toBeInstanceOf(
      AiTenantBoundaryError,
    );
    expect(service.rateLimitBucket({ botId: first.id, guildId: "guild-a" })).not.toBe(
      service.rateLimitBucket({ botId: second.id, guildId: "guild-a" }),
    );

    expect(first).not.toHaveProperty("credential");
    expect(JSON.stringify(first)).not.toContain("encrypted-value");
    expect(first.credentialFingerprint).toBe("sha256:abcd");
  });

  it("suspends one bot and schedules data deletion for that identity", async () => {
    const service = new WhiteLabelService({
      enabled: true,
      deletionGraceMs: 1_000,
      now: () => new Date("2026-12-19T00:00:00.000Z"),
    });
    const bot = await service.register(
      "owner-a",
      "123456",
      {
        ciphertext: "encrypted-value-not-a-real-secret",
        keyVersion: "v1",
        fingerprint: "sha256:abcd",
      },
      ["guild-a"],
    );
    await service.suspend("owner-a", bot.id);
    expect(await service.mayServe(bot.id, "guild-a")).toBe(false);
    expect((await service.remove("owner-a", bot.id)).deletionAt).toBe("2026-12-19T00:00:01.000Z");
  });
});
