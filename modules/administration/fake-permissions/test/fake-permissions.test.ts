import { describe, expect, it } from "vitest";

import {
  FAKE_PERMISSION_KEYS,
  FakePermissionService,
  grantSatisfies,
  MemoryFakePermissionRepository,
  normalizeFakePermission,
} from "../src/service.js";

describe("fake permissions", () => {
  it("normalizes keys, de-duplicates grants and treats fake administrator narrowly", async () => {
    const repository = new MemoryFakePermissionRepository();
    const service = new FakePermissionService(repository, 5, () => new Date("2026-01-01"));
    const permissions = await service.grant(
      "bot",
      "guild",
      "123",
      "`administrator` ADMINISTRATOR",
      "owner",
      true,
    );
    const grants = await service.list("bot", "guild");
    expect(permissions).toEqual(["administrator"]);
    expect(grants).toHaveLength(1);
    expect(grantSatisfies("ban_members", ["123"], grants)).toBe(true);
    expect(normalizeFakePermission("`BAN_MEMBERS`")).toBe("ban_members");
  });

  it("requires explicit confirmation for dangerous grants and normal enforcement does not vanish", async () => {
    const repository = new MemoryFakePermissionRepository();
    const service = new FakePermissionService(repository);
    await expect(service.grant("bot", "guild", "123", "ban_members", "owner")).rejects.toThrow(
      "confirm",
    );
    await expect(service.grant("bot", "guild", "123", "manage_messages", "owner")).rejects.toThrow(
      "confirm",
    );
    const grants = await service.grant("bot", "guild", "123", "ban_members", "owner", true);
    expect(grants).toEqual(["ban_members"]);
    await service.removeDeletedRole("bot", "guild", "123");
    expect(await service.list("bot", "guild")).toEqual([]);
  });

  it("rejects unknown keys and publishes the current key catalogue", () => {
    expect(() => normalizeFakePermission("owner")).toThrow("not a valid");
    expect(FAKE_PERMISSION_KEYS).toContain("use_external_sounds");
  });
});
