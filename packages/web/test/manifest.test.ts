import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { ModuleManifest } from "@openbotia/core";

import {
  serializeAuditEntry,
  serializeModuleManifests,
  settingFieldModel,
  validateWebSetting,
} from "../src/index.js";

const manifest: ModuleManifest = {
  id: "sample",
  name: { key: "sample.name", fallback: "Sample" },
  description: { key: "sample.description", fallback: "A sample module." },
  defaultEnabled: true,
  retention: { category: "test", stores: "none", retention: "None." },
  commands: [
    {
      path: ["sample", "say"],
      summary: { key: "say.summary", fallback: "Say something." },
      description: { key: "say.description", fallback: "Returns a message." },
      arguments: [
        {
          name: "message",
          type: "string",
          description: { key: "message", fallback: "Message to say." },
          required: true,
        },
      ],
      scope: "guild",
      handler: async () => ({ content: "ok" }),
    },
  ],
  settings: [
    {
      key: "sample.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: { key: "enabled.label", fallback: "Enabled" },
      help: { key: "enabled.help", fallback: "Turns the module on." },
      scope: "guild",
    },
    {
      key: "sample.token",
      type: "secret",
      schema: z.string(),
      defaultValue: "",
      label: { key: "token.label", fallback: "Token" },
      help: { key: "token.help", fallback: "External token." },
      scope: "guild",
      sensitive: true,
    },
  ],
};

describe("web manifest serialization", () => {
  it("creates JSON-safe commands and JSON Schema without runtime handlers", () => {
    const document = serializeModuleManifests([manifest]);
    const command = document.modules[0]?.commands[0];
    const setting = document.modules[0]?.settings[0];

    expect(command).toMatchObject({ path: "sample say", summary: "Say something." });
    expect(command).not.toHaveProperty("handler");
    expect(setting?.schema).toMatchObject({ type: "boolean" });
    expect(() => JSON.stringify(document)).not.toThrow();
  });

  it("never exports the default or value of a sensitive setting", () => {
    const setting = serializeModuleManifests([manifest]).modules[0]?.settings[1];
    expect(setting).toMatchObject({ key: "sample.token", sensitive: true });
    expect(setting).not.toHaveProperty("defaultValue");
  });

  it("rejects duplicate setting keys", () => {
    expect(() => serializeModuleManifests([manifest, { ...manifest, id: "other" }])).toThrow(
      "Duplicate setting key",
    );
  });

  it("redacts sensitive values in audit responses", () => {
    const document = serializeModuleManifests([manifest]);
    const entry = serializeAuditEntry(
      {
        id: "audit-1",
        botId: "bot",
        guildId: "guild",
        settingKey: "sample.token",
        oldValue: "old-secret",
        newValue: "new-secret",
        actorId: "42",
        actorKind: "member",
        source: "dashboard",
        createdAt: new Date().toISOString(),
      },
      document.modules[0]?.settings ?? [],
    );
    expect(entry).toMatchObject({ oldValue: "[redacted]", newValue: "[redacted]" });
  });

  it("validates browser form values with the generated JSON Schema", () => {
    const setting = serializeModuleManifests([manifest]).modules[0]?.settings[0];
    expect(setting).toBeDefined();
    expect(settingFieldModel(setting!).kind).toBe("boolean");
    expect(validateWebSetting(setting!, true).valid).toBe(true);
    expect(validateWebSetting(setting!, "not-a-boolean")).toMatchObject({ valid: false });
  });
});
