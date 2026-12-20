import { describe, expect, it } from "vitest";

import { InformationService, pageItems } from "../src/service.js";
import type { InformationProvider } from "../src/service.js";

const provider: InformationProvider = {
  user: async (_guild, id) => ({
    id,
    name: "Member",
    createdAt: new Date("2020-01-01"),
    joinedAt: new Date("2021-01-01"),
    roleIds: ["role"],
    badges: [],
    bot: false,
  }),
  server: async () => ({
    id: "guild",
    name: "Server",
    ownerId: "owner",
    createdAt: new Date("2020-01-01"),
    memberCount: 3,
    humanCount: 2,
    botCount: 1,
    boostCount: 0,
    channelCount: 4,
    features: [],
  }),
  role: async () => ({
    id: "role",
    name: "Role",
    position: 1,
    colour: 0,
    memberCount: 1,
    permissions: ["view_channel"],
    hoisted: false,
    mentionable: false,
  }),
  roles: async () =>
    Array.from({ length: 45 }, (_, index) => ({
      id: String(index),
      name: `Role ${index}`,
      position: index,
      colour: 0,
      memberCount: 1,
      permissions: [],
      hoisted: false,
      mentionable: false,
    })),
  channel: async () => ({
    id: "channel",
    name: "chat",
    type: "text",
    createdAt: new Date("2020-01-01"),
    ageRestricted: false,
  }),
  memberPermissions: async () => [
    { permission: "ban_members", allowed: true, source: "fake", sourceId: "role" },
  ],
  bans: async () => ({ items: [] }),
  bot: async () => ({
    name: "OpenBotia",
    version: "1.0.0",
    uptimeSeconds: 10,
    guildCount: 2,
    sourceUrl: "https://example.test/source",
  }),
};

describe("information", () => {
  it("pages large role lists without dumping thousands of entries", () => {
    const page = pageItems(
      Array.from({ length: 1200 }, (_, index) => index),
      21,
      50,
    );
    expect(page.items).toHaveLength(50);
    expect(page.pages).toBe(24);
  });

  it("explains fake permission sources", async () => {
    const service = new InformationService(provider);
    expect(await service.permissions("guild", "member")).toContain("fake role");
  });

  it("clearly reports absent optional presence and bug-report integrations", async () => {
    const service = new InformationService(provider);
    await expect(service.devices("guild", "member")).rejects.toThrow("presence worker");
    await expect(service.reportBug("member", "a useful report")).rejects.toThrow(
      "operator report sink",
    );
  });
});
