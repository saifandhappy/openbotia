import { describe, expect, it } from "vitest";

import { CommandRegistry, MemorySettingsStore, SettingsRegistry } from "@openbotia/core";
import { buildSlashCommands } from "@openbotia/discord";
import { defaultTranslator } from "@openbotia/i18n";

import { infoManifest } from "../src/index.js";

describe("information module manifest", () => {
  it("exposes the ping command on prefix, slash, help, and Discord registration", async () => {
    const registry = new CommandRegistry().registerModule(infoManifest);
    const prefix = registry.parsePrefix("ping");
    const slash = buildSlashCommands(registry.slashCommands(defaultTranslator));

    expect(prefix?.command.path).toEqual(["info", "ping"]);
    const info = slash.find((command) => command.name === "info");
    expect(info?.name).toBe("info");
    expect(info?.options).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "ping", type: 1 })]),
    );
    expect(registry.help(defaultTranslator)).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "info ping" })]),
    );

    const services = {
      translator: defaultTranslator,
      latency: 12,
      version: "0.0.1",
    };
    const prefixResult = await prefix?.command.handler({
      botId: "bot",
      guildId: "guild",
      actorId: "actor",
      transport: "prefix",
      args: {},
      flags: {},
      services,
    });
    const slashResult = await prefix?.command.handler({
      botId: "bot",
      guildId: "guild",
      actorId: "actor",
      transport: "slash",
      args: {},
      flags: {},
      services,
    });
    expect(prefixResult?.content).toBe(slashResult?.content);
  });

  it("registers its stored settings without module-specific database code", async () => {
    const settings = new SettingsRegistry({
      store: new MemorySettingsStore(),
    }).registerModules([infoManifest]);

    await expect(settings.get({ botId: "bot", guildId: "guild" }, "info.prefix")).resolves.toBe(
      ",",
    );
    await settings.set({ botId: "bot", guildId: "guild" }, "info.prefix", "!", {
      actor: { id: "actor", kind: "member" },
      source: "test",
    });
    await expect(settings.get({ botId: "bot", guildId: "guild" }, "info.prefix")).resolves.toBe(
      "!",
    );
    const generated = new CommandRegistry()
      .registerModule(infoManifest)
      .parsePrefix("config info set prefix ?");
    expect(generated?.command.path).toEqual(["config", "info", "set"]);
  });
});
