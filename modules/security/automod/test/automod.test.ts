import { describe, expect, it, vi } from "vitest";

import {
  AutomodService,
  blockedWordMatches,
  defaultAutomodConfiguration,
  matchAutomod,
  MemoryAutomodRepository,
  RunawayGuard,
  validateRegexPattern,
} from "../src/service.js";
import type { AutomodGateway, AutomodMessage } from "../src/service.js";

const base: AutomodMessage = {
  id: "message",
  guildId: "guild",
  channelId: "channel",
  authorId: "member",
  content: "hello",
  attachmentCount: 0,
  mentionCount: 0,
  isBot: false,
  isWebhook: false,
  memberRoleIds: ["member-role"],
  isAdministrator: false,
  hasManageMessages: false,
  createdAt: new Date(),
};

describe("automod", () => {
  it("matches smart words and respects member, role, and channel exemptions", () => {
    const config = defaultAutomodConfiguration("bot", "guild");
    config.filters.words = { enabled: true, actions: [{ at: 1, action: "delete" }] };
    config.blockedWords = ["hello"];
    expect(matchAutomod({ ...base, content: "h3ll0 world" }, config)[0]?.filter).toBe("words");
    config.exemptions = [{ kind: "role", id: "member-role", filter: "words" }];
    expect(matchAutomod(base, config)).toEqual([]);
    expect(blockedWordMatches("say hello!", "hello", "whole")).toBe(true);
  });

  it("rejects risky regular expressions", () => {
    expect(() => validateRegexPattern("nested", "(a+)+")).toThrow("nested quantifiers");
    expect(() => validateRegexPattern("look", "(?=secret)secret")).toThrow("lookarounds");
    expect(() => validateRegexPattern("valid", "price\\\\s+low")).not.toThrow();
  });

  it("escalates repeated violations and calls the concrete gateway", async () => {
    const repository = new MemoryAutomodRepository();
    const config = defaultAutomodConfiguration("bot", "guild");
    config.filters.words = {
      enabled: true,
      actions: [
        { at: 1, action: "delete" },
        { at: 3, action: "timeout", durationMs: 60_000 },
      ],
    };
    config.blockedWords = ["forbidden"];
    await repository.saveConfiguration(config);
    const gateway: AutomodGateway = {
      deleteMessage: vi.fn(),
      applyAction: vi.fn(),
      sendNotice: vi.fn(),
    };
    const service = new AutomodService(repository, gateway);
    const message = { ...base, content: "forbidden" };
    await service.process(message, "bot");
    await service.process(message, "bot");
    const third = await service.process(message, "bot");
    expect(third).toMatchObject({ action: "timeout", violationCount: 3 });
    expect(gateway.applyAction).toHaveBeenCalledWith(
      message,
      "timeout",
      60_000,
      expect.stringContaining("words"),
    );
  });

  it("pauses a runaway channel after a sustained deletion burst", () => {
    const guard = new RunawayGuard(60_000, 20, 0.6);
    const now = new Date();
    let pause = false;
    for (let index = 0; index < 21; index += 1) {
      pause = guard.record("channel", true, now).pause;
    }
    expect(pause).toBe(true);
    expect(guard.isPaused("channel", new Date(now.getTime() + 1))).toBe(true);
  });
});
