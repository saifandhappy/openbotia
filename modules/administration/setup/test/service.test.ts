import { describe, expect, it } from "vitest";

import { MemorySetupStore, SetupService } from "../src/index.js";
import type {
  PlannedResource,
  PlannedSetting,
  SetupResourceAdapter,
  SetupSettingsAdapter,
} from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Resources implements SetupResourceAdapter {
  readonly existing = new Map<string, { discordId: string; fingerprint: string }>();
  readonly created: PlannedResource[] = [];
  readonly removed: string[] = [];
  private sequence = 0;
  async find(_target: unknown, resource: PlannedResource) {
    const existing = this.existing.get(resource.logicalKey);
    return existing ? { ...existing } : undefined;
  }
  async create(_target: unknown, resource: PlannedResource, parentDiscordId: string | null) {
    void parentDiscordId;
    this.sequence += 1;
    const record = {
      discordId: `${resource.kind}-${this.sequence}`,
      fingerprint: `clean:${resource.name}`,
    };
    this.created.push({ ...resource });
    this.existing.set(resource.logicalKey, record);
    return { ...record };
  }
  async fingerprint(_target: unknown, _kind: unknown, discordId: string) {
    return [...this.existing.values()].find((record) => record.discordId === discordId)
      ?.fingerprint;
  }
  async remove(_target: unknown, _kind: unknown, discordId: string) {
    this.removed.push(discordId);
  }
}

class Settings implements SetupSettingsAdapter {
  writes: PlannedSetting[] = [];
  modules: string[] = [];
  async writeBatch(_target: unknown, _actor: string, values: readonly PlannedSetting[]) {
    this.writes.push(...values.map((value) => ({ ...value })));
  }
  async moduleState(_target: unknown, _actor: string, moduleId: string, enabled: boolean) {
    if (enabled) this.modules.push(moduleId);
  }
}

function createService() {
  const resources = new Resources();
  const settings = new Settings();
  const service = new SetupService(
    new MemorySetupStore(),
    resources,
    settings,
    { missing: async () => [] },
    {
      sendJoinGreeting: async () => undefined,
      sendOwnerDm: async () => undefined,
    },
  );
  return { service, resources, settings };
}

describe("setup service", () => {
  it("does not create anything before confirmation and is idempotent", async () => {
    const { service, resources, settings } = createService();
    const plan = await service.begin(target, "owner", "support");
    expect(resources.created).toHaveLength(0);
    expect(settings.writes).toHaveLength(0);
    const applied = await service.confirm(target, plan.id, "owner");
    const second = await service.confirm(target, plan.id, "owner");
    expect(applied.status).toBe("applied");
    expect(second.resources).toHaveLength(plan.plannedResources.length);
    expect(resources.created).toHaveLength(plan.plannedResources.length);
    expect(settings.modules).toEqual(["tickets"]);
  });

  it("reuses existing resources and only undoes unchanged setup-created items", async () => {
    const { service, resources } = createService();
    resources.existing.set("staff-category", {
      discordId: "existing-category",
      fingerprint: "existing",
    });
    const plan = await service.begin(target, "owner", "moderation");
    const applied = await service.confirm(target, plan.id, "owner");
    const changedRole = applied.resources.find((resource) => resource.logicalKey === "jailed-role");
    if (!changedRole) throw new Error("Missing role");
    resources.existing.set("jailed-role", {
      discordId: changedRole.discordId,
      fingerprint: "changed-after-setup",
    });
    const result = await service.undo(target, plan.id, "owner");
    expect(result.skipped).toBe(2);
    expect(result.removed).toBe(4);
    expect(resources.removed).not.toContain("existing-category");
    expect(resources.removed).not.toContain(changedRole.discordId);
  });
});
