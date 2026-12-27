import { describe, expect, it } from "vitest";

import { CatalogueTranslator, defaultTranslator, en } from "../src/index.js";
import type { MessageCatalogue } from "../src/index.js";

const fr: MessageCatalogue = {
  "commands.info.ping.summary": "Vérifie la latence de la passerelle du bot.",
  "commands.info.ping.reply": "Pong. Latence de la passerelle : {latency} ms.",
};

describe("catalogue translator", () => {
  it("looks up known keys in the English catalogue", () => {
    expect(defaultTranslator).toBeInstanceOf(CatalogueTranslator);
    expect(defaultTranslator.translate("modules.info.name")).toBe("Information");
    expect(defaultTranslator.translate("commands.info.ping.summary")).toBe(
      "Check the bot's gateway latency.",
    );
    expect(new CatalogueTranslator({ en }).translate("commands.config.list.summary")).toBe(
      "List generated settings.",
    );
  });

  it("interpolates variables and stringifies non-string values", () => {
    expect(defaultTranslator.translate("commands.info.ping.reply", { latency: 42 })).toBe(
      "Pong. Gateway latency: 42 ms.",
    );
    expect(defaultTranslator.translate("commands.info.ping.reply", { latency: 0 })).toBe(
      "Pong. Gateway latency: 0 ms.",
    );
    expect(defaultTranslator.translate("commands.info.version.reply", { version: "1.2.3" })).toBe(
      "OpenBotia 1.2.3 is running.",
    );
    expect(defaultTranslator.translate("commands.info.version.reply", { version: 2 })).toBe(
      "OpenBotia 2 is running.",
    );
  });

  it("leaves placeholders untouched when a variable is missing", () => {
    expect(defaultTranslator.translate("commands.info.ping.reply")).toBe(
      "Pong. Gateway latency: {latency} ms.",
    );
    expect(defaultTranslator.translate("commands.info.ping.reply", {})).toBe(
      "Pong. Gateway latency: {latency} ms.",
    );
    expect(defaultTranslator.translate("commands.info.ping.reply", { latency: undefined })).toBe(
      "Pong. Gateway latency: {latency} ms.",
    );
    expect(defaultTranslator.translate("commands.errors.missing_argument", { other: "x" })).toBe(
      "Missing required argument: {argument}.",
    );
  });

  it("only substitutes valid placeholder names and replaces every occurrence", () => {
    const translator = new CatalogueTranslator({
      en: {
        greeting: "Hello {user.name}, welcome to {server-name}! {user.name} ({count_2})",
        invalid: "{1st} {not valid} {a.b} {x-y} {a_b}",
        flags: "enabled={enabled}",
      },
    });

    expect(
      translator.translate("greeting", {
        "user.name": "Ada",
        "server-name": "OpenBotia",
        count_2: 3,
      }),
    ).toBe("Hello Ada, welcome to OpenBotia! Ada (3)");
    expect(
      translator.translate("invalid", {
        "1st": "one",
        "not valid": "nope",
        "a.b": "dot",
        "x-y": "dash",
        a_b: "underscore",
      }),
    ).toBe("{1st} {not valid} dot dash underscore");
    expect(translator.translate("flags", { enabled: false })).toBe("enabled=false");
  });

  it("uses the requested locale and falls back to English for missing keys", () => {
    const translator = new CatalogueTranslator({ en, fr });

    expect(translator.translate("commands.info.ping.reply", { latency: 12 }, "fr")).toBe(
      "Pong. Latence de la passerelle : 12 ms.",
    );
    expect(translator.translate("commands.info.ping.summary", {}, "fr")).toBe(
      "Vérifie la latence de la passerelle du bot.",
    );
    expect(translator.translate("commands.info.version.reply", { version: "2.0.0" }, "fr")).toBe(
      "OpenBotia 2.0.0 is running.",
    );
    expect(translator.translate("commands.info.ping.summary", {}, "de")).toBe(
      "Check the bot's gateway latency.",
    );
    expect(translator.translate("commands.info.ping.summary")).toBe(
      "Check the bot's gateway latency.",
    );
  });

  it("returns the key itself when no catalogue contains it", () => {
    expect(defaultTranslator.translate("commands.unknown.key")).toBe("commands.unknown.key");
    expect(new CatalogueTranslator({ en, fr }).translate("missing.key", {}, "fr")).toBe(
      "missing.key",
    );
    expect(defaultTranslator.translate("commands.info.ping.reply", { latency: 5 }, "de")).toBe(
      "Pong. Gateway latency: 5 ms.",
    );
  });

  it("honours a custom fallback locale for default and missing lookups", () => {
    const translator = new CatalogueTranslator({ en, fr }, "fr");

    expect(translator.translate("commands.info.ping.reply", { latency: 12 })).toBe(
      "Pong. Latence de la passerelle : 12 ms.",
    );
    expect(translator.translate("commands.info.version.reply", { version: "2.0.0" }, "en")).toBe(
      "OpenBotia 2.0.0 is running.",
    );
    expect(translator.translate("commands.info.ping.summary", {}, "de")).toBe(
      "Vérifie la latence de la passerelle du bot.",
    );
    expect(translator.translate("commands.config.list.summary", {}, "de")).toBe(
      "commands.config.list.summary",
    );
  });
});

describe("English catalogue", () => {
  it("maps every key to a non-empty string", () => {
    const entries = Object.entries(en);
    expect(entries.length).toBeGreaterThan(0);
    for (const [key, value] of entries) {
      expect(key.trim()).not.toBe("");
      expect(typeof value).toBe("string");
      expect(value.trim()).not.toBe("");
    }
  });

  it("resolves every key through the default translator", () => {
    for (const [key, value] of Object.entries(en)) {
      const translated = defaultTranslator.translate(key);
      expect(translated).toBe(value);
      expect(translated.trim()).not.toBe("");
    }
  });

  it("uses valid interpolation placeholders in every message", () => {
    for (const value of Object.values(en)) {
      for (const match of value.matchAll(/\{([^}]*)\}/gu)) {
        expect(match[1]).toMatch(/^[a-zA-Z][\w.-]*$/u);
      }
    }
  });
});
