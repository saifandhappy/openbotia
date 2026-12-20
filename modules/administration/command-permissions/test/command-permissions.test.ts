import { describe, expect, it } from "vitest";

import {
  CommandPermissionService,
  evaluateCommandPolicy,
  MemoryCommandPermissionRepository,
  defaultCommandPermissionConfiguration,
} from "../src/service.js";

describe("command permissions", () => {
  it("evaluates ignore, bot channel, disable and restriction in order", async () => {
    const repository = new MemoryCommandPermissionRepository();
    const service = new CommandPermissionService(repository);
    await service.disable("bot", "guild", "moderation ban", "allowed");
    const config = await service.restrict("bot", "guild", "moderation ban", "staff");
    const invocation = {
      path: ["moderation", "ban"],
      moduleId: "moderation",
      channelId: "allowed",
      actorId: "member",
      roleIds: ["staff"],
      hasManageServer: false,
      hasManageMessages: false,
    };
    expect(
      evaluateCommandPolicy(invocation, (await repository.get("bot", "guild")) ?? config),
    ).toMatchObject({
      allowed: false,
      reason: expect.stringContaining("disabled"),
    });
  });

  it("keeps restrictions from widening normal permissions and staff ignores silent", () => {
    const config = defaultCommandPermissionConfiguration("bot", "guild");
    config.restrictions = [{ target: "moderation ban", roleId: "staff" }];
    config.ignored = [{ kind: "channel", id: "ignored" }];
    const invocation = {
      path: ["moderation", "ban"],
      moduleId: "moderation",
      channelId: "normal",
      actorId: "member",
      roleIds: [],
      hasManageServer: false,
      hasManageMessages: false,
    };
    expect(evaluateCommandPolicy(invocation, config).allowed).toBe(false);
    expect(evaluateCommandPolicy({ ...invocation, channelId: "ignored" }, config)).toMatchObject({
      allowed: false,
      silent: true,
    });
  });

  it("refuses disabling lock-out and protection commands", async () => {
    const service = new CommandPermissionService(new MemoryCommandPermissionRepository());
    await expect(service.disable("bot", "guild", "antinuke")).rejects.toThrow("Protected");
    await expect(service.disable("bot", "guild", "setup")).rejects.toThrow("Protected");
  });

  it("lets administrators bypass disable only when configured", () => {
    const config = defaultCommandPermissionConfiguration("bot", "guild");
    config.disabled = [{ target: "utility calc" }];
    const invocation = {
      path: ["utility", "calc"],
      moduleId: "utility",
      channelId: "channel",
      actorId: "admin",
      roleIds: [],
      hasManageServer: true,
      hasManageMessages: true,
    };
    expect(evaluateCommandPolicy(invocation, config).allowed).toBe(true);
    config.administratorsBypass = false;
    expect(evaluateCommandPolicy(invocation, config).allowed).toBe(false);
  });
});
