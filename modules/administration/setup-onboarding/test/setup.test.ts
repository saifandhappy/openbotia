import { describe, expect, it, vi } from "vitest";

import { MemorySetupRepository, missingSetupPermissions, SetupService } from "../src/service.js";
import type { SetupGateway, SetupResourcePlan } from "../src/service.js";

function gateway() {
  const inventory = new Map<string, { kind: SetupResourcePlan["kind"]; fingerprint: string }>();
  const settings = new Map<string, string>();
  let counter = 0;
  const changed = new Set<string>();
  const adapter: SetupGateway = {
    findResource: vi.fn(async (_guild, kind, name) => {
      const found = [...inventory.entries()].find(
        ([, value]) => value.kind === kind && value.fingerprint.includes(name),
      );
      return found ? { id: found[0], fingerprint: found[1].fingerprint } : undefined;
    }),
    createResource: vi.fn(async (_guild, plan) => {
      const id = `resource-${(counter += 1)}`;
      const snapshot = { kind: plan.kind, fingerprint: `${plan.kind}:${plan.name}` };
      inventory.set(id, snapshot);
      return { id, fingerprint: snapshot.fingerprint };
    }),
    fingerprint: vi.fn(async (_guild, resource) => {
      const item = inventory.get(resource.id);
      return item
        ? changed.has(resource.id)
          ? `${item.fingerprint}:changed`
          : item.fingerprint
        : undefined;
    }),
    deleteResource: vi.fn(async (_guild, resource) => {
      inventory.delete(resource.id);
    }),
    applySetting: vi.fn(async (_guild, key, value) => {
      settings.set(key, value);
    }),
    readSetting: vi.fn(async (_guild, key) => settings.get(key)),
    clearSetting: vi.fn(async (_guild, key) => {
      settings.delete(key);
    }),
  };
  return { adapter, inventory, changed, settings };
}

describe("setup onboarding", () => {
  it("does not create anything until the plan is confirmed", async () => {
    const implementation = gateway();
    const service = new SetupService(new MemorySetupRepository(), implementation.adapter);
    const run = await service.plan("bot", "guild", "admin", "community");
    expect(implementation.adapter.createResource).not.toHaveBeenCalled();
    const complete = await service.confirm("bot", "guild", "admin", run.id);
    expect(complete.status).toBe("complete");
    expect(complete.results.some((result) => result.created)).toBe(true);
  });

  it("reuses existing resources and confirmation is idempotent", async () => {
    const implementation = gateway();
    const service = new SetupService(new MemorySetupRepository(), implementation.adapter);
    const run = await service.plan("bot", "guild", "admin", "minimal");
    await service.confirm("bot", "guild", "admin", run.id);
    const second = await service.confirm("bot", "guild", "admin", run.id);
    expect(second.results).toHaveLength(run.resources.length);
    expect(implementation.adapter.createResource).toHaveBeenCalledTimes(run.resources.length);
  });

  it("keeps resources changed after setup when undoing", async () => {
    const implementation = gateway();
    const repository = new MemorySetupRepository();
    const service = new SetupService(repository, implementation.adapter);
    const run = await service.plan("bot", "guild", "admin", "minimal");
    const complete = await service.confirm("bot", "guild", "admin", run.id);
    const role = complete.results.find((result) => result.planKey === "jailed-role");
    if (!role) throw new Error("Expected jailed role.");
    implementation.changed.add(role.id);
    const result = await service.undo("bot", "guild", "admin", run.id);
    expect(result.kept).toContain("jailed-role");
    expect(implementation.inventory.has(role.id)).toBe(true);
  });

  it("reports permissions instead of claiming setup is possible", () => {
    expect(
      missingSetupPermissions({
        required: ["ManageChannels", "ManageRoles", "ViewAuditLog"],
        available: ["ManageChannels"],
      }),
    ).toEqual(["ManageRoles", "ViewAuditLog"]);
  });
});
