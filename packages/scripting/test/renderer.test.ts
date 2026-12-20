import { describe, expect, it } from "vitest";

import { renderScript, ScriptValidationError, validateScript } from "../src/index.js";
import { renderScript as renderInBrowserEntry } from "../src/browser.js";

describe("script renderer", () => {
  it("renders variables, conditionals, and all classic separators", () => {
    const rendered = renderScript(
      "{if user.bot == Yes}Bot {user.name:upper}{else}Welcome {user.name}{/if}" +
        "{embed}{title: Hello && there}$v{description: Account created at {date.utc}} " +
        "{field: Status :: Ready || true}",
      {
        now: new Date("2026-01-01T00:00:00.000Z"),
        variables: {
          "user.bot": true,
          "user.name": "open botia",
          "date.utc": "2026-01-01",
        },
      },
    );

    expect(rendered.mode).toBe("classic");
    expect(rendered.content).toBe("Bot OPEN BOTIA");
    expect(rendered.embeds?.[0]).toMatchObject({
      title: "Hello && there",
      description: "Account created at 2026-01-01",
      fields: [{ name: "Status", value: "Ready", inline: true }],
    });
  });

  it("keeps member values opaque to script parsing", () => {
    const rendered = renderScript("{content: Hello {user.name}}", {
      variables: { "user.name": "{embed}{title: injected}@everyone" },
    });

    expect(rendered.content).toBe("Hello {embed}{title: injected}@\u200Beveryone");
    expect(rendered.embeds).toBeUndefined();
  });

  it("supports the Components V2 text layout", () => {
    const rendered = renderScript("{cv2}{text: Hi {user.name}}{separator}", {
      variables: { "user.name": "Ada" },
    });

    expect(rendered).toMatchObject({
      mode: "components-v2",
      components: [{ type: "text", content: "Hi Ada" }, { type: "separator" }],
    });
  });

  it("returns explicit Discord-limit errors", () => {
    const result = validateScript(`{embed}{title: ${"x".repeat(257)}}`);
    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ part: "embed title" })]),
    );
    expect(() => renderScript("{image: file:///private-file.png}")).toThrow(ScriptValidationError);
  });

  it("produces identical Node and browser entry-point output", () => {
    const script =
      "{cv2}{container}{text: Hi {user.name}}{/container}" +
      "{actionrow}{select: choice && Pick one}{option: One && 1}{/actionrow}";
    const context = {
      variables: { "user.name": "Ada <@123>" },
      now: new Date("2026-01-01T00:00:00.000Z"),
    };

    expect(renderInBrowserEntry(script, context)).toEqual(renderScript(script, context));
  });

  it("expands custom scripts, detects cycles, and sanitizes user mentions", () => {
    const rendered = renderScript("{cscript:greeting}", {
      variables: { "user.name": "<@123> @everyone" },
      includes: { greeting: "{content: Hello {user.name}}" },
    });
    expect(rendered.content).toBe("Hello <@\u200B123> @\u200Beveryone");
    expect(() =>
      renderScript("{cscript:a}", { includes: { a: "{cscript:b}", b: "{cscript:a}" } }),
    ).toThrow("circular");
  });

  it("reports unknown parts when validating while preserving literal compatibility rendering", () => {
    expect(validateScript("{unknown: value}").valid).toBe(false);
    expect(renderScript("{unknown: value}").content).toBe("{unknown: value}");
  });
});
