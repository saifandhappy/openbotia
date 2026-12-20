import { describe, expect, it, vi } from "vitest";

import { DiscoveryService, moderateDiscoveryDraft } from "../src/index.js";
import type { DiscoveryListingDraft } from "../src/index.js";

const tenantA = { botId: "bot-a", guildId: "guild-a" };
const draft: DiscoveryListingDraft = {
  name: "A community",
  shortDescription: "A useful place to talk and learn.",
  longDescription: "A long description for a friendly public community that follows the rules.",
  tags: ["chat"],
  language: "en",
  category: "community",
  inviteCode: "validInvite",
  sharedScriptIds: [],
  memberCount: 100,
  serverAgeDays: 90,
};

describe("discovery moderation and reporting", () => {
  it("is explicitly disabled by default", async () => {
    await expect(new DiscoveryService().create(tenantA, draft)).rejects.toThrow("disabled");
  });

  it("sanitises untrusted listing content and puts edits back in review", async () => {
    const service = new DiscoveryService({ enabled: true, reviewQueue: false });
    const unsafe = moderateDiscoveryDraft(
      {
        ...draft,
        longDescription:
          "Friendly chat <script>alert(1)</script> ![bad](https://example.com/a.png) https://example.com/remote",
      },
      20,
      30,
    );
    expect(unsafe.safe).toBe(false);
    expect(unsafe.longDescription).not.toContain("<script>");
    expect(unsafe.longDescription).not.toContain("example.com");

    const listing = await service.create(tenantA, draft);
    expect(listing.state).toBe("approved");
    const edited = await service.edit(tenantA, {
      ...draft,
      shortDescription: "A changed public description.",
      longDescription:
        "A changed public description that is safe and must be reviewed before publishing.",
    });
    expect(edited.state).toBe("pending_review");
  });

  it("hides a listing after distinct reports reach the threshold", async () => {
    const service = new DiscoveryService({
      enabled: true,
      reviewQueue: false,
      reportHideThreshold: 2,
    });
    await service.create(tenantA, draft);
    await service.report(tenantA, "reporter-1", "misleading");
    const hidden = await service.report(tenantA, "reporter-2", "scam");
    expect(hidden.state).toBe("hidden");
    await expect(service.report(tenantA, "reporter-2", "scam")).rejects.toThrow("already reported");
  });

  it("ranks recent same-hour bumps together ahead of a 14-day-old listing", async () => {
    let now = new Date("2026-12-19T12:30:00.000Z");
    const service = new DiscoveryService({
      enabled: true,
      reviewQueue: false,
      now: () => now,
    });
    const first = await service.create(tenantA, draft);
    const second = await service.create(
      { botId: "bot-a", guildId: "guild-b" },
      { ...draft, name: "Another", inviteCode: "secondInvite" },
    );
    const third = await service.create(
      { botId: "bot-a", guildId: "guild-c" },
      { ...draft, name: "Old", inviteCode: "thirdInvite" },
    );

    await service.bump(tenantA, {
      id: "user-a",
      isMember: true,
      accountAgeDays: 40,
    });
    await service.bump(
      { botId: "bot-a", guildId: "guild-b" },
      { id: "user-b", isMember: true, accountAgeDays: 40 },
    );
    now = new Date("2026-12-19T12:40:00.000Z");
    const ranked = await service.rank();
    expect(ranked.map((listing) => listing.id)).toEqual(
      expect.arrayContaining([first.id, second.id, third.id]),
    );
    expect(ranked.slice(0, 2).map((listing) => listing.id)).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
    expect(ranked[2]?.id).toBe(third.id);
  });

  it("repairs a dead invite or hides the listing and enforces bump policy", async () => {
    const repair = vi.fn(async () => "newInvite");
    const service = new DiscoveryService({
      enabled: true,
      reviewQueue: false,
      inviteChecker: {
        check: async () => false,
        repair,
      },
    });
    await service.create(tenantA, draft);
    expect((await service.verifyInvite(tenantA)).inviteCode).toBe("newInvite");
    expect(repair).toHaveBeenCalledOnce();
    await expect(
      service.bump(tenantA, { id: "new-account", isMember: true, accountAgeDays: 2 }),
    ).rejects.toThrow("at least");
  });
});
