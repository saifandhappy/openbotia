import { describe, expect, it } from "vitest";

import {
  DEFAULT_AUTOPFP_POLICY,
  autopfpConfigured,
  reportAutoPfpImage,
  selectAutoPfpImage,
  validateImageRights,
  type AutoPfpImage,
  type AutoPfpLibrary,
} from "../src/index.js";

const image = (id: string): AutoPfpImage => ({
  id,
  category: "nature",
  kind: "pfp",
  objectKey: `library/nature/${id}`,
  source: "Operator-owned collection",
  licenceNote: "Operator licence grant",
  safeForGeneralAudience: true,
  hidden: false,
});

describe("AutoPFP", () => {
  it("does not claim configuration without policy and a configured library", () => {
    const library: AutoPfpLibrary = {
      descriptor: {
        name: "library",
        kind: "image-library",
        terms: "operator-library",
        requirements: ["object_storage"],
      },
      configured: () => false,
      images: async () => [],
    };
    expect(autopfpConfigured(library, DEFAULT_AUTOPFP_POLICY)).toBe(false);
    expect(
      autopfpConfigured(undefined, {
        ...DEFAULT_AUTOPFP_POLICY,
        legalReviewApproved: true,
      }),
    ).toBe(false);
  });

  it("rejects missing rights metadata and avoids images in recent history", () => {
    expect(() => validateImageRights({ ...image("one"), source: "" })).toThrow(/source/);
    const selection = selectAutoPfpImage([image("one"), image("two")], ["one"], "pfp", "seed");
    expect(selection?.image.id).toBe("two");
    expect(selection?.nextRecentIds).toEqual(["one", "two"]);
  });

  it("hides a reported image everywhere immediately", () => {
    const result = reportAutoPfpImage(image("one"), {
      imageId: "one",
      reporterId: "member",
      reason: "unsafe",
      reportedAt: new Date(0),
    });
    expect(result.image.hidden).toBe(true);
    expect(selectAutoPfpImage([result.image], [], "pfp", "seed")).toBeUndefined();
  });
});
