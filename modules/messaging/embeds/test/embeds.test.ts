import { describe, expect, it, vi } from "vitest";

import {
  EmbedService,
  MemoryEmbedRepository,
  assertSafeMentions,
  renderEmbedScript,
} from "../src/service.js";
import type { EmbedGateway, MentionPolicy } from "../src/service.js";

const context = {
  actorId: "member",
  actorName: "Member",
  guildId: "guild",
  guildName: "Server",
};
const noMentions: MentionPolicy = { allowEveryone: false, allowRoles: false };

describe("embeds", () => {
  it("renders and validates saved scripts with the caller context", () => {
    const message = renderEmbedScript(
      "{embed}{title:Hello {user.name}}{description:Guild: {guild.name}}",
      context,
    );
    expect(message.embeds?.[0]).toMatchObject({
      title: "Hello Member",
      description: "Guild: Server",
    });
    expect(() => assertSafeMentions("@everyone", noMentions)).toThrow("@everyone");
  });

  it("refuses to edit non-bot messages and copies only when adapter exists", async () => {
    const gateway: EmbedGateway = {
      send: vi.fn().mockResolvedValue("message"),
      edit: vi.fn(),
      isBotMessage: vi.fn().mockResolvedValue(false),
    };
    const service = new EmbedService(new MemoryEmbedRepository(), gateway);
    await expect(
      service.edit("bot", "guild", "channel", "message", "hello", context, noMentions),
    ).rejects.toThrow("Only messages owned");
    await expect(service.copy("channel", "message")).rejects.toThrow(
      "no Discord message-to-script adapter",
    );
    expect(gateway.edit).not.toHaveBeenCalled();
  });

  it("posts a tracked saved version and syncs stale copies", async () => {
    const repository = new MemoryEmbedRepository();
    const gateway: EmbedGateway = {
      send: vi.fn().mockResolvedValue("message"),
      edit: vi.fn(),
      isBotMessage: vi.fn().mockResolvedValue(true),
    };
    const service = new EmbedService(repository, gateway);
    await service.save("bot", "guild", "welcome", "First", "staff", noMentions);
    await service.post("bot", "guild", "welcome", "channel", context, noMentions);
    await service.save("bot", "guild", "welcome", "Second", "staff", noMentions);
    expect(await service.sync("bot", "guild", "welcome", context, noMentions)).toBe(1);
    expect(gateway.edit).toHaveBeenCalledTimes(1);
  });
});
