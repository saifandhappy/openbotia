import { describe, expect, it } from "vitest";

import { DiscordTestHarness, MockDiscordApiError } from "../src/index.js";

describe("mock Discord harness", () => {
  it("emits partial gateway events and records REST calls", async () => {
    const harness = new DiscordTestHarness();
    const events: string[] = [];
    harness.gateway.on("messageCreate", (_message, meta) => {
      events.push(`${meta.cached}:${meta.partial}`);
    });

    await harness.gateway.emitPartial("messageCreate", { id: "partial" });
    await harness.rest.sendMessage("actor-1", "channel-1", "hello");

    expect(events).toEqual(["false:true"]);
    expect(harness.rest.calls[0]).toMatchObject({
      method: "POST",
      actorId: "actor-1",
    });
  });

  it("enforces permission, hierarchy, and webhook limits", async () => {
    const harness = new DiscordTestHarness();
    await expect(
      harness.rest.editRole("actor-1", "target-1", "role-bot", true),
    ).rejects.toMatchObject({ status: 403, code: 50_013 });

    const channel = harness.model.channels.get("channel-1");
    if (!channel) {
      throw new Error("channel missing");
    }
    channel.webhookIds.push(...Array.from({ length: 15 }, (_, index) => `existing-${index}`));
    await expect(
      harness.rest.createWebhook("actor-1", "channel-1", "OpenBotia"),
    ).rejects.toBeInstanceOf(MockDiscordApiError);
  });
});
