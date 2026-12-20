import { describe, expect, it } from "vitest";

import { CustomizationService, MemoryCustomizationStore } from "../src/index.js";
import type {
  CustomizationEntitlementAdapter,
  ProfileAdapter,
  ProfileState,
} from "../src/index.js";

class ProfilePort implements ProfileAdapter {
  applications: ProfileState[] = [];
  resets = 0;

  async apply(_target: { botId: string; guildId: string }, state: ProfileState) {
    this.applications.push(structuredClone(state));
    return [];
  }

  async reset() {
    this.resets += 1;
  }

  async validateAsset(_target: unknown, _kind: unknown, source: string) {
    if (!source.startsWith("https://")) {
      throw new Error("Unsafe image.");
    }
    return `asset:${source}`;
  }
}

class Entitlements implements CustomizationEntitlementAdapter {
  profile = true;
  theme = true;

  async allowed(_target: unknown, key: string) {
    return key.includes("theme") ? this.theme : this.profile;
  }
}

describe("customization service", () => {
  it("validates identity fields and refuses protected names", async () => {
    const profile = new ProfilePort();
    const service = new CustomizationService(
      new MemoryCustomizationStore(),
      profile,
      new Entitlements(),
    );
    const target = { botId: "bot", guildId: "guild" };

    await expect(service.setNickname(target, "actor", "Discord Staff")).rejects.toThrow("reserved");
    await expect(service.setBio(target, "actor", "x".repeat(191))).rejects.toThrow("190");
    const state = await service.setNickname(target, "actor", "Community helper");
    expect(state.nickname).toBe("Community helper");
    expect(profile.applications).toHaveLength(1);
  });

  it("applies a persona atomically and resets when an entitlement is lost", async () => {
    const profile = new ProfilePort();
    const entitlements = new Entitlements();
    const service = new CustomizationService(new MemoryCustomizationStore(), profile, entitlements);
    const target = { botId: "bot", guildId: "guild" };

    const state = await service.applyPersona(target, "actor", "minimal");
    expect(state.theme.embeds).toBe(false);
    expect(state.tone).toBe("terse");

    entitlements.theme = false;
    const reset = await service.reconcileEntitlement(target);
    expect(reset.persona).toBe("neutral");
    expect(profile.resets).toBe(1);
  });
});
