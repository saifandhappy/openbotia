import { describe, expect, it } from "vitest";

import { openBotiaManifests } from "@openbotia/catalog";
import { CommandRegistry } from "@openbotia/core";
import { buildSlashCommands } from "@openbotia/discord";
import { defaultTranslator } from "@openbotia/i18n";

describe("bot command registration", () => {
  const registry = new CommandRegistry().registerModules(openBotiaManifests);

  it("serializes the complete catalog with the Discord builder", () => {
    const commands = buildSlashCommands(registry.slashCommands(defaultTranslator));
    expect(commands.length).toBeLessThanOrEqual(100);
    const config = commands.find((command) => command.name === "config");
    expect(config?.options?.map((option) => option.name)).toEqual(["list", "get", "set", "reset"]);
    for (const option of config?.options ?? []) {
      expect(option).toMatchObject({
        options: expect.arrayContaining([
          expect.objectContaining({ name: "module", required: true }),
        ]),
      });
    }
  });

  it("routes every slash config action back to its original prefix handler", () => {
    for (const manifest of openBotiaManifests) {
      if (!manifest.settings?.length) continue;
      for (const action of ["list", "get", "set", "reset"]) {
        const command = registry.findSlash(["config", action], manifest.id);
        expect(command?.path).toEqual(["config", manifest.id, action]);
        expect(command).toBe(registry.find(`config ${manifest.id} ${action}`));
      }
    }
    expect(registry.findSlash(["config", "set"], "unknown")).toBeUndefined();
    expect(registry.find("afk card")).toBe(registry.findSlash(["afk", "card", "edit"]));
  });
});
