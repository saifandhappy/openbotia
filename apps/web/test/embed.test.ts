import { describe, expect, it } from "vitest";

import { createEmbedScript, validateEmbedDraft } from "../src/lib/embed.js";

describe("embed builder contracts", () => {
  it("refuses an empty or over-limit message", () => {
    expect(
      validateEmbedDraft({
        mode: "classic",
        content: "",
        title: "",
        description: "",
        footer: "",
      }).valid,
    ).toBe(false);
    expect(
      validateEmbedDraft({
        mode: "classic",
        content: "x".repeat(2_001),
        title: "",
        description: "",
        footer: "",
      }),
    ).toMatchObject({ valid: false, errors: { content: expect.any(String) } });
  });

  it("exports a JSON script without evaluating user content", () => {
    const script = createEmbedScript({
      mode: "classic",
      content: "<script>alert(1)</script>",
      title: "Hello",
      description: "Preview",
      footer: "Footer",
    });
    expect(script).toContain("<script>alert(1)</script>");
    expect(() => JSON.parse(script)).not.toThrow();
  });
});
