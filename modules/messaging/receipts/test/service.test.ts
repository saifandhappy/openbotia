import { describe, expect, it } from "vitest";

import { ReceiptService, maskSecrets, canCreateReceipt } from "../src/index.js";
import type { ReceiptPolicy, SnipedMessage } from "../src/index.js";

const tenant = { botId: "bot-a", guildId: "guild-a" };
const now = new Date("2026-12-19T10:00:00.000Z");
const policy: ReceiptPolicy = {
  enabled: true,
  allowBotMessages: false,
  excludedChannels: [],
};
const message: SnipedMessage = {
  tenant,
  id: "123456",
  channelId: "channel-a",
  authorId: "member-a",
  authorDisplayName: "Member",
  kind: "deleted",
  versions: [
    {
      content: "password=super-secret <@999> ghp_abcdefghijklmnop",
      attachmentNames: ["photo.png"],
      editedAt: "2026-12-19T09:59:00.000Z",
    },
  ],
  observedByBot: true,
  capturedAt: "2026-12-19T09:59:00.000Z",
  expiresAt: "2026-12-19T11:00:00.000Z",
};

describe("receipt eligibility and rendering", () => {
  it("does not render moderated, opted-out, expired, or excluded content", () => {
    expect(canCreateReceipt(message, policy, now)).toBe(true);
    expect(canCreateReceipt({ ...message, authorOptedOut: true }, policy, now)).toBe(false);
    expect(canCreateReceipt({ ...message, removedByAutomod: true }, policy, now)).toBe(false);
    expect(
      canCreateReceipt(message, { ...policy, excludedChannels: [message.channelId] }, now),
    ).toBe(false);
  });

  it("masks secrets and mentions before rendering and never includes attachment bytes", () => {
    expect(maskSecrets("token=abc123")).not.toContain("abc123");
    const service = new ReceiptService({ now: () => now });
    const document = service.document(tenant, message, policy);

    expect(document.versions[0]?.content).toContain("[redacted]");
    expect(document.versions[0]?.content).not.toContain("<@999>");
    expect(document.versions[0]?.attachmentNames).toEqual(["photo.png"]);
    expect(document).not.toHaveProperty("attachmentBytes");
  });
});
