import { describe, expect, it } from "vitest";

import { TagLibrary, validatePublishedScript } from "../src/index.js";

describe("tag scripts", () => {
  it("refuses custom-id components that require an owning feature", () => {
    expect(() => validatePublishedScript("{button:Do not use|custom-id|button|primary}")).toThrow(
      /link buttons/,
    );
  });
});

describe("tags", () => {
  it("renders caller and args while suppressing mass and role mentions", () => {
    const tags = new TagLibrary();
    tags.add("rules", "{content:Read {args} @everyone <@&123>}", "owner", false);
    const result = tags.use({
      name: "rules",
      actorId: "member",
      roleIds: [],
      args: "carefully",
      variables: { user: "Ada" },
    });
    expect(result.message.content).toContain("carefully");
    expect(result.message.content).not.toContain("@everyone");
    expect(result.message.content).not.toContain("<@&123>");
    expect(result.record.useCount).toBe(1);
  });

  it("supports aliases, ownership checks, transfer, and role restrictions", () => {
    const tags = new TagLibrary();
    tags.add("welcome", "{content:Hello}", "owner", false);
    tags.alias("welcome", "hello", "owner", false);
    tags.restrict("hello", "staff", "owner", false);
    expect(() => tags.use({ name: "hello", actorId: "member", roleIds: [], args: "" })).toThrow(
      /role/,
    );
    expect(
      tags.use({ name: "hello", actorId: "staff-member", roleIds: ["staff"], args: "" }).message
        .content,
    ).toBe("Hello");
    tags.transfer("hello", "owner", "new-owner");
    expect(() => tags.edit("hello", "new", "owner", false)).toThrow(/owner/);
  });

  it("requires automod configuration for member-created tags", () => {
    const tags = new TagLibrary();
    expect(() => tags.add("member-tag", "{content:hello}", "member", true)).toThrow(
      /not configured/,
    );
  });
});
