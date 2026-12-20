import { describe, expect, it, vi } from "vitest";

import { PersonaService, validatePersonaProfile } from "../src/index.js";
import type { PersonaProfile } from "../src/index.js";

const tenantA = { botId: "bot-a", guildId: "guild-a" };
const profile: PersonaProfile = {
  tenant: tenantA,
  nickname: "Helper",
  bio: "Server helper",
  nameFont: "default",
  nameEffect: "none",
  colours: ["#5865F2", "#FFFFFF"],
  theme: "default",
  tone: "friendly",
};

describe("persona policy and tenancy", () => {
  it("rejects protected names and invalid fixed-length fields", () => {
    expect(() => validatePersonaProfile({ ...profile, nickname: "Discord" }, [])).toThrow(
      "protected",
    );
    expect(() => validatePersonaProfile({ ...profile, nickname: "x".repeat(33) }, [])).toThrow(
      "32",
    );
  });

  it("applies one batch and keeps server profiles isolated", async () => {
    const applier = { apply: vi.fn(async () => undefined) };
    const service = new PersonaService(applier);

    const result = await service.apply(tenantA, profile, "actor", []);
    expect(applier.apply).toHaveBeenCalledOnce();
    expect(result.batchId).toMatch(/.+/);
    expect(await service.current({ botId: "bot-a", guildId: "guild-b" })).toBeUndefined();
    expect(await service.current(tenantA)).toEqual(profile);
  });
});
