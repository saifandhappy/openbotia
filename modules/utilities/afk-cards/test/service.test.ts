import { describe, expect, it, vi } from "vitest";

import { AfkCardService } from "../src/index.js";
import type { AfkCardMemberState } from "../src/index.js";

const tenant = { botId: "bot-a", guildId: "guild-a", userId: "member-a" };
const state: AfkCardMemberState = {
  tenant,
  userId: "member-a",
  displayName: "Member",
  reason: "Away <@999> @everyone",
  awaySince: "2026-12-19T09:00:00.000Z",
  expectedBackAt: "2026-12-19T12:00:00.000Z",
  currentTrack: "An optional track",
  theme: "night",
};

describe("AFK cards", () => {
  it("neutralises mentions and builds correct time data without pinging", async () => {
    const service = new AfkCardService({
      now: () => new Date("2026-12-19T10:00:00.000Z"),
    });
    const document = await service.document(tenant, state);

    expect(document.awayForMs).toBe(3_600_000);
    expect(document.reason).not.toContain("<@999>");
    expect(document.reason).not.toContain("@everyone");
    expect(document.currentTrack).toBe("An optional track");
  });

  it("uses a configured renderer and refuses filtered reasons", async () => {
    const render = vi.fn(async () => new Uint8Array([1, 2, 3]));
    const service = new AfkCardService({
      renderer: { render },
      reasonFilter: { validate: async () => false },
    });

    await expect(service.render(tenant, state)).rejects.toThrow("content policy");
    expect(render).not.toHaveBeenCalled();
  });
});
