import { describe, expect, it } from "vitest";

import {
  BirthdayRegistry,
  HighlightRegistry,
  TranslationUtility,
  discordTimestamp,
  parseBirthday,
  parseColour,
  unavailableDiscordUtility,
} from "../src/index.js";

describe("colour and timestamp helpers", () => {
  it("parses CSS colour values", () => {
    expect(parseColour("#fff")).toMatchObject({
      hex: "#FFFFFF",
      rgb: { red: 255, green: 255, blue: 255 },
    });
    expect(() => parseColour("not-a-colour")).toThrow();
  });

  it("creates timestamps from relative, absolute, and timezone-local inputs", () => {
    expect(discordTimestamp("1h", "R", { now: 0 })).toBe("<t:3600:R>");
    expect(discordTimestamp("2026-01-02T00:00:00Z")).toBe("<t:1767312000:F>");
    expect(discordTimestamp("2026-01-02 09:00", "F", { timezone: "America/New_York" })).toBe(
      "<t:1767362400:F>",
    );
  });
});

describe("birthdays", () => {
  it("never returns or displays an optional birth year", () => {
    const birthdays = new BirthdayRegistry();
    birthdays.setBirthday("member", "1994-05-20");
    expect(birthdays.get("member")).not.toHaveProperty("year");
    birthdays.configureServer({
      guildId: "guild",
      timezone: "UTC",
      announcementChannelId: "birthday-channel",
      birthdayRoleId: "role",
    });
    expect(
      birthdays.announcements({
        guildId: "guild",
        memberIds: ["member"],
        now: new Date("2026-05-20T12:00:00Z"),
      }),
    ).toEqual([
      expect.objectContaining({
        userId: "member",
        channelId: "birthday-channel",
        roleId: "role",
        content: "Happy birthday, <@member>!",
      }),
    ]);
  });

  it("honours server privacy and leap-day policy", () => {
    const birthdays = new BirthdayRegistry();
    birthdays.setBirthday("member", "02-29");
    birthdays.setVisibility("member", "guild", true);
    expect(birthdays.get("member", "guild")).toBeUndefined();
    expect(() => parseBirthday("2025-02-29")).toThrow();
  });
});

describe("highlights and external utilities", () => {
  it("notifies only visible inactive readers and suppresses blocked authors", () => {
    const highlights = new HighlightRegistry();
    highlights.add("guild", "reader", "release notes");
    highlights.block("guild", "reader", "blocked");
    const message = {
      guildId: "guild",
      channelId: "channel",
      messageId: "message",
      authorId: "author",
      content: "New release notes are here @everyone",
      authorIsBot: false,
      jumpUrl: "https://discord.test/message",
    };
    const visible = {
      visibleMemberIds: ["reader"],
      activeChannelMemberIds: [],
    };
    expect(highlights.notifications({ message, ...visible })).toEqual([
      expect.objectContaining({
        memberId: "reader",
        keyword: "release notes",
        directMessage: true,
        allowedMentions: [],
      }),
    ]);
    expect(
      highlights.notifications({
        message: { ...message, authorId: "blocked", content: "release notes" },
        ...visible,
      }),
    ).toEqual([]);
  });

  it("explicitly reports translation, dictionary, and Discord integrations as unavailable", async () => {
    const utility = new TranslationUtility();
    await expect(utility.translate("member", "fr", "hello")).resolves.toEqual({
      status: "not_configured",
      service: "translation",
    });
    await expect(utility.define("hello")).resolves.toEqual({
      status: "not_configured",
      service: "dictionary",
    });
    expect(unavailableDiscordUtility("poll")).toEqual({
      status: "not_configured",
      service: "discord",
    });
  });
});
