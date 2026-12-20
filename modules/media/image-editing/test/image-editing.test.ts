import { describe, expect, it } from "vitest";

import {
  DEFAULT_IMAGE_LIMITS,
  IMAGE_OPERATION_CATALOGUE,
  assertSafeResolvedImageUrl,
  makeImageJob,
  resolveImageInput,
  validateImageMetadata,
} from "../src/index.js";

describe("image editing contracts", () => {
  it("uses the documented input priority and honours recent-image and avatar opt-outs", () => {
    const selected = resolveImageInput(
      [
        { kind: "caller-avatar", reference: "self" },
        { kind: "recent-channel", reference: "recent" },
        {
          kind: "mentioned-avatar",
          reference: "avatar",
          authorMemberId: "member",
          authorOptedOut: true,
        },
        { kind: "reply", reference: "reply" },
        { kind: "argument-url", reference: "url" },
        { kind: "attachment", reference: "attachment" },
      ],
      true,
    );
    expect(selected?.kind).toBe("attachment");
    expect(
      resolveImageInput([{ kind: "recent-channel", reference: "recent" }], false),
    ).toBeUndefined();
  });

  it("rejects decompression bombs, oversized files, and private resolved URLs", () => {
    expect(validateImageMetadata({ width: 10_000, height: 10_000 }, DEFAULT_IMAGE_LIMITS)).toEqual({
      valid: false,
      reason: "The image exceeds the safe pixel limit.",
    });
    expect(
      validateImageMetadata(
        { width: 10, height: 10, frames: 2 },
        { ...DEFAULT_IMAGE_LIMITS, maxPixels: 150 },
      ).valid,
    ).toBe(false);
    expect(
      validateImageMetadata({ bytes: DEFAULT_IMAGE_LIMITS.maxBytes + 1 }, DEFAULT_IMAGE_LIMITS)
        .valid,
    ).toBe(false);
    expect(() => assertSafeResolvedImageUrl("https://127.0.0.1/image.png", ["127.0.0.1"])).toThrow(
      /Private/,
    );
    expect(() =>
      assertSafeResolvedImageUrl("https://example.test/image.png", ["169.254.169.254"]),
    ).toThrow(/public/);
    expect(() =>
      assertSafeResolvedImageUrl("https://[::ffff:a9fe:1]/image.png", ["::ffff:a9fe:1"]),
    ).toThrow(/Private/);
  });

  it("builds bounded queue jobs from a catalogue entry and marks only allowed animation", () => {
    const spin = makeImageJob(
      {
        id: "job",
        botId: "bot",
        guildId: "guild",
        requestedBy: "member",
        operation: "spin",
        sourceObjectKey: "incoming/job",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      },
      DEFAULT_IMAGE_LIMITS,
    );
    expect(spin.animatedOutput).toBe(true);
    expect(
      IMAGE_OPERATION_CATALOGUE.some((item) => item.name === "removebg" && item.provider),
    ).toBe(true);
  });
});
