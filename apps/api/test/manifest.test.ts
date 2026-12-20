import { describe, expect, it } from "vitest";

import { openBotiaManifests } from "@openbotia/catalog";
import { serializeModuleManifests, validateWebSetting } from "@openbotia/web";

describe("published module catalog", () => {
  it("validates every public setting default against the schema sent to the dashboard", () => {
    const { modules } = serializeModuleManifests(openBotiaManifests);
    for (const setting of modules.flatMap((module) => module.settings)) {
      if (setting.sensitive) {
        expect(setting).not.toHaveProperty("defaultValue");
        continue;
      }
      const result = validateWebSetting(setting, setting.defaultValue ?? null);
      expect(result.errors, setting.key).toEqual([]);
    }
  });
});
