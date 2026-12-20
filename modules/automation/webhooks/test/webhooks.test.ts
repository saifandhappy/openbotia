import { describe, expect, it } from "vitest";

import {
  ManagedWebhookManager,
  decryptWebhookToken,
  encryptWebhookToken,
  validateWebhookName,
} from "../src/index.js";
import type { DiscordWebhookApi, EncryptionKey } from "../src/index.js";

const key: EncryptionKey = {
  id: "key-v1",
  bytes: new Uint8Array(32).fill(7),
};

function api(): DiscordWebhookApi & { sent: Array<Record<string, unknown>> } {
  return {
    sent: [],
    async create() {
      return { id: `discord-${this.sent.length}`, token: "secret-token" };
    },
    async send(input) {
      this.sent.push({ ...input });
      return { messageId: "message-1" };
    },
    async edit() {},
    async update(input) {
      return { id: input.webhookId };
    },
    async deleteMessage() {},
    async delete() {},
  };
}

describe("managed webhooks", () => {
  it("encrypts tokens and never includes cleartext in public records", async () => {
    const encrypted = encryptWebhookToken("highly-secret", key);
    expect(encrypted.ciphertext).not.toContain("highly-secret");
    expect(decryptWebhookToken(encrypted, key)).toBe("highly-secret");
    expect(() => decryptWebhookToken(encrypted, { ...key, bytes: new Uint8Array(32) })).toThrow();

    const adapter = api();
    const manager = new ManagedWebhookManager({ api: adapter, encryptionKey: key });
    const created = await manager.create({
      guildId: "guild",
      channelId: "channel",
      creatorId: "staff",
      name: "News",
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") throw new Error("expected webhook");
    expect(JSON.stringify(manager.list("guild"))).not.toContain("secret-token");
    expect(JSON.stringify(created.value)).not.toContain("secret-token");
  });

  it("refuses protected names and reports unconfigured external services", async () => {
    expect(validateWebhookName("Discord")).toBe("protected_name");
    const manager = new ManagedWebhookManager();
    await expect(
      manager.create({
        guildId: "guild",
        channelId: "channel",
        creatorId: "staff",
        name: "News",
      }),
    ).resolves.toEqual({ status: "unavailable", reason: "not_configured" });
  });

  it("reuses pool hooks and enforces sender role locks", async () => {
    const manager = new ManagedWebhookManager({ api: api(), encryptionKey: key });
    const first = await manager.create({
      guildId: "guild",
      channelId: "channel",
      creatorId: "staff",
      name: "Feeds",
      purposeGroup: "feeds",
      lockRoleId: "feeders",
    });
    const second = await manager.create({
      guildId: "guild",
      channelId: "channel",
      creatorId: "other",
      name: "Feeds again",
      purposeGroup: "feeds",
    });
    if (first.status !== "ok" || second.status !== "ok") throw new Error("expected pool");
    expect(second.value.shortId).toBe(first.value.shortId);

    await expect(
      manager.send(
        first.value.shortId,
        {
          memberId: "member",
          roleIds: [],
          mayMentionEveryone: true,
          mayMentionRoles: true,
        },
        { script: "hello" },
      ),
    ).resolves.toEqual({ status: "denied", reason: "role_locked" });
  });

  it("only edits messages recorded as managed", async () => {
    const manager = new ManagedWebhookManager({ api: api(), encryptionKey: key });
    await expect(
      manager.edit("channel", "outside", "changed", {
        memberId: "staff",
        roleIds: [],
        mayMentionEveryone: false,
        mayMentionRoles: false,
      }),
    ).resolves.toEqual({ status: "denied", reason: "managed_only" });
  });

  it("renames, moves, locks, and recreates missing hooks without exposing tokens", async () => {
    const manager = new ManagedWebhookManager({ api: api(), encryptionKey: key });
    const created = await manager.create({
      guildId: "guild",
      channelId: "one",
      creatorId: "staff",
      name: "News",
    });
    if (created.status !== "ok") throw new Error("expected webhook");
    await expect(manager.rename(created.value.shortId, "Updates")).resolves.toMatchObject({
      status: "ok",
      value: { defaultName: "Updates" },
    });
    await expect(manager.move(created.value.shortId, "two")).resolves.toMatchObject({
      status: "ok",
      value: { channelId: "two" },
    });
    manager.lock(created.value.shortId, "staff-role");
    manager.markMissing(created.value.shortId);
    await expect(
      manager.send(
        created.value.shortId,
        {
          memberId: "staff",
          roleIds: ["staff-role"],
          mayMentionEveryone: false,
          mayMentionRoles: false,
        },
        { script: "recreated" },
      ),
    ).resolves.toMatchObject({ status: "ok" });
    expect(manager.get(created.value.shortId)?.state).toBe("active");
  });
});
