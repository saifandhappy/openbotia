import { z } from "zod";
import { describe, expect, it } from "vitest";

import type { JsonValue, ModuleManifest, SettingsTarget } from "@openbotia/core";

import { ConfigureService } from "../src/index.js";
import type { ConfigureAdapter } from "../src/index.js";

const feature: ModuleManifest = {
  id: "sample",
  name: { key: "sample", fallback: "Sample" },
  description: { key: "sample.description", fallback: "A test feature." },
  defaultEnabled: false,
  settings: [
    {
      key: "sample.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: { key: "sample.enabled", fallback: "Enabled" },
      help: { key: "sample.enabled.help", fallback: "Switch it." },
      scope: "guild",
    },
  ],
  retention: { category: "test", stores: "configuration", retention: "Test only." },
};

class Adapter implements ConfigureAdapter {
  readonly values = new Map<string, JsonValue>();
  readonly states = new Map<string, boolean>();
  readonly writes: Array<{ target: SettingsTarget; key: string; value: JsonValue }> = [];

  manifests(): readonly ModuleManifest[] {
    return [feature];
  }

  async isEnabled(target: SettingsTarget, moduleId: string): Promise<boolean> {
    return this.states.get(`${target.botId}:${target.guildId}:${moduleId}`) ?? false;
  }

  async setEnabled(target: SettingsTarget, moduleId: string, enabled: boolean): Promise<void> {
    this.states.set(`${target.botId}:${target.guildId}:${moduleId}`, enabled);
  }

  async read(target: SettingsTarget, key: string): Promise<JsonValue> {
    return (
      this.values.get(`${target.botId}:${target.guildId}:${key}`) ??
      feature.settings![0]!.defaultValue
    );
  }

  async write(target: SettingsTarget, key: string, value: JsonValue): Promise<void> {
    this.values.set(`${target.botId}:${target.guildId}:${key}`, structuredClone(value));
    this.writes.push({ target, key, value });
  }

  translate(text: { key: string; fallback: string }): string {
    return text.fallback;
  }
}

describe("configure service", () => {
  it("locks a card to its opener and always reads fresh values", async () => {
    const adapter = new Adapter();
    const service = new ConfigureService(adapter);
    const target = { botId: "bot", guildId: "guild" };
    const card = service.open(target, "owner", "sample");

    await expect(service.change(card.id, "other", "sample.enabled", true)).rejects.toThrow(
      "your own",
    );
    await service.change(card.id, "owner", "sample.enabled", true);

    await expect(service.values(card.id, "owner")).resolves.toEqual([
      expect.objectContaining({ key: "sample.enabled", value: true }),
    ]);
  });

  it("resets in one audited batch and manages module state", async () => {
    const adapter = new Adapter();
    const service = new ConfigureService(adapter);
    const target = { botId: "bot", guildId: "guild" };
    const card = service.open(target, "owner", "sample");

    await service.change(card.id, "owner", "sample.enabled", true);
    await expect(service.reset(card.id, "owner")).resolves.toBe(1);
    await service.setModuleEnabled(target, "owner", "sample", true);

    expect(adapter.writes.at(-1)?.value).toBe(false);
    await expect(service.listFeatures(target)).resolves.toEqual([
      expect.objectContaining({ id: "sample", enabled: true }),
    ]);
  });
});
