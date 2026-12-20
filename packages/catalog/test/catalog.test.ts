import { describe, expect, it } from "vitest";

import { CommandRegistry, MemorySettingsStore, SettingsRegistry } from "@openbotia/core";

import catalog from "../package.json" with { type: "json" };
import { openBotiaManifests } from "../src/index.js";

describe("module catalog", () => {
  it("registers a manifest for every declared module dependency", () => {
    const modules = Object.keys(catalog.dependencies).filter(
      (name) => name.startsWith("@openbotia/") && name !== "@openbotia/core",
    );
    const registered = openBotiaManifests.map(({ id }) => `@openbotia/${id}`);
    expect(registered.sort()).toEqual(modules.sort());
  });

  it("registers every setting with a valid default and its declaring module", () => {
    const registry = new SettingsRegistry({ store: new MemorySettingsStore() }).registerModules(
      openBotiaManifests,
    );
    for (const manifest of openBotiaManifests) {
      expect(registry.definitionsFor(manifest.id)).toEqual(manifest.settings ?? []);
    }
    const schema = registry.definition("moderation.jailed_role")?.schema;
    expect(schema?.safeParse("123456").success).toBe(true);
    expect(schema?.safeParse("role name").success).toBe(false);
  });

  it("contains unique module ids and registers all prefix/slash definitions", () => {
    const ids = openBotiaManifests.map((manifest) => manifest.id);
    expect(new Set(ids).size).toBe(ids.length);

    const registry = new CommandRegistry().registerModules(openBotiaManifests);
    expect(registry.moduleManifests()).toHaveLength(openBotiaManifests.length);
    expect(registry.commands().length).toBeGreaterThan(600);
  });

  it("keeps the generated slash tree within Discord's 100-root limit", () => {
    const registry = new CommandRegistry().registerModules(openBotiaManifests);
    const translator = {
      translate(key: string) {
        return key;
      },
    };
    expect(registry.slashCommands(translator).length).toBeLessThanOrEqual(100);

    const direct = new Map<string, number>();
    const grouped = new Map<string, number>();
    for (const manifest of openBotiaManifests) {
      for (const command of manifest.commands ?? []) {
        const root = command.path[0];
        if (command.path.length === 1) {
          direct.set(root, (direct.get(root) ?? 0) + 1);
        } else {
          grouped.set(root, (grouped.get(root) ?? 0) + 1);
        }
      }
    }
    const conflicts = [...direct.keys()].filter((root) => grouped.has(root));
    expect(conflicts).toEqual([]);
  });
});
