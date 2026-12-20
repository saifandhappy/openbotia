import { describe, expect, it } from "vitest";

import { CustomScriptService, MemoryCustomScriptStore } from "../src/index.js";
import type { CustomScriptLimitAdapter, CustomScriptPolicyAdapter } from "../src/index.js";

const limits: CustomScriptLimitAdapter = { maximum: async () => 100 };
const policy: CustomScriptPolicyAdapter = { canUsePrivilegedMentions: async () => false };
const target = { botId: "bot", guildId: "guild" };

describe("custom script service", () => {
  it("expands includes and refuses cycles", async () => {
    const service = new CustomScriptService(new MemoryCustomScriptStore(), limits, policy);
    await service.save(target, "actor", "footer", "{footer: Made with care}");
    await service.save(target, "actor", "card", "{embed}{description: Welcome}{cscript:footer}");

    const rendered = await service.render(target, "card");
    expect(rendered.embeds?.[0]?.footer?.text).toBe("Made with care");

    await expect(service.save(target, "actor", "footer", "{cscript:card}")).rejects.toThrow(
      "cycle",
    );
  });

  it("tracks usage and requires confirmation before deleting a used script", async () => {
    const service = new CustomScriptService(new MemoryCustomScriptStore(), limits, policy);
    await service.save(target, "actor", "footer", "{content: footer}");
    await service.registerUsage(target, "Welcome {cscript:footer}", "welcome-message", "default");

    await expect(service.remove(target, "footer")).rejects.toThrow("Confirm");
    await expect(service.usage(target, "footer")).resolves.toEqual([
      { ownerType: "welcome-message", ownerId: "default" },
    ]);
    await expect(service.remove(target, "footer", true)).resolves.toBe(true);
  });
});
