import { describe, expect, it, vi } from "vitest";

import { PermissionsBitField } from "discord.js";
import type { Guild, Message, Snowflake } from "discord.js";
import { assertRoleGrants } from "@openbotia/core";

import {
  ManagedWebhookPool,
  discordRoleGrantReader,
  isPrivateAddress,
  resolvePermission,
  safeSendMessage,
  validatePublicUrl,
  validateWebhookIdentity,
} from "../src/index.js";
import type { ManagedWebhookClient, WebhookProvider } from "../src/index.js";

describe("Discord permission and write helpers", () => {
  it("rechecks role rank and privileges for every self-assignment", async () => {
    const role = { position: 2, managed: false, permissions: new PermissionsBitField() };
    const guild = {
      id: "guild",
      roles: { fetch: async () => new Map([["role", role]]) },
      members: {
        fetch: async () => ({ roles: { highest: { position: 4 } } }),
        fetchMe: async () => ({ roles: { highest: { position: 8 } } }),
      },
    } as unknown as Guild;
    const reader = discordRoleGrantReader(guild);
    const grant = () => assertRoleGrants(reader, "guild", "member", ["role"]);
    await expect(grant()).resolves.toBeUndefined();
    role.position = 4;
    await expect(grant()).rejects.toThrow("hierarchy");
    role.position = 2;
    role.permissions.add(PermissionsBitField.Flags.BanMembers);
    await expect(grant()).rejects.toThrow("Privileged");
  });

  it("normalizes permission names and blocks broad mention pings", async () => {
    expect(resolvePermission("manage_server")).toBeDefined();
    const send = vi.fn(async () => ({ id: "message" }));
    await safeSendMessage(
      { send },
      { content: "@everyone", allowedMentions: { parse: ["everyone"], repliedUser: true } },
    );

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        allowedMentions: { parse: [], repliedUser: false },
      }),
    );
  });

  it("reuses one managed webhook per channel and purpose", async () => {
    const client = webhookClient("short-id");
    const provider: WebhookProvider = {
      find: vi.fn(async () => undefined),
      create: vi.fn(async () => client),
    };
    const pool = new ManagedWebhookPool(provider);

    const first = await pool.get("channel" as Snowflake, "logging", {
      name: "OpenBotia Logs",
    });
    const second = await pool.get("channel" as Snowflake, "logging", {
      name: "OpenBotia Logs",
    });

    expect(first).toBe(second);
    expect(provider.create).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveProperty("token");
    expect(() => validateWebhookIdentity({ name: "Discord Moderator" })).toThrow("protected");
  });
});

describe("hardened URL fetcher", () => {
  it("rejects private, loopback, link-local, mapped, and documentation addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "169.254.1.1",
      "192.168.1.1",
      "100.64.0.1",
      "::1",
      "fe80::1",
      "fc00::1",
      "2001:db8::1",
      "::ffff:127.0.0.1",
    ]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it("rejects credentials, local names, unexpected ports, and private DNS answers", async () => {
    await expect(
      validatePublicUrl(new URL("https://user:secret@example.com/image.png"), async () => [
        { address: "93.184.216.34", family: 4 },
      ]),
    ).rejects.toMatchObject({ code: "url" });
    await expect(
      validatePublicUrl(new URL("http://localhost/image.png"), async () => [
        { address: "127.0.0.1", family: 4 },
      ]),
    ).rejects.toMatchObject({ code: "address" });
    await expect(
      validatePublicUrl(new URL("http://example.com:8080/image.png"), async () => [
        { address: "93.184.216.34", family: 4 },
      ]),
    ).rejects.toMatchObject({ code: "url" });
    await expect(
      validatePublicUrl(new URL("https://media.example/image.png"), async () => [
        { address: "10.1.2.3", family: 4 },
      ]),
    ).rejects.toMatchObject({ code: "address" });
  });
});

function webhookClient(shortId: string): ManagedWebhookClient {
  return {
    shortId,
    id: "webhook" as Snowflake,
    channelId: "channel" as Snowflake,
    purpose: "logging",
    send: async () => ({ id: "message" }) as Message,
    editMessage: async () => ({ id: "message" }) as Message,
    deleteMessage: async () => undefined,
  };
}
