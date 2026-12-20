import { z } from "zod";

import type { ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

export const receiptsManifest: ModuleManifest = {
  id: "receipts",
  name: text("modules.receipts.name", "Receipts"),
  description: text(
    "modules.receipts.description",
    "Opt-in image receipts from eligible short-lived snipe cache entries.",
  ),
  defaultEnabled: false,
  retention: {
    category: "short-lived observed message cache and hall post metadata",
    stores: "message",
    retention:
      "Source content remains in the existing cache only. Hall metadata is retained with the server.",
  },
  commands: [
    {
      path: ["receipt", "show"],
      aliases: ["receipt"],
      summary: text("commands.receipt.summary", "Render an eligible snipe entry."),
      description: text(
        "commands.receipt.description",
        "Creates an image from text the bot actually observed in the short-lived cache.",
      ),
      arguments: [
        {
          name: "index",
          description: text("commands.receipt.index", "Cache entry index."),
          type: "number",
          required: false,
          min: 1,
          max: 100,
        },
      ],
      scope: "guild",
      handler: async () => ({
        content:
          "Receipt rendering is available only when the server enables it and a media renderer is configured.",
        ephemeral: true,
      }),
    },
    {
      path: ["receipt", "save"],
      summary: text("commands.receipt.save.summary", "Save a receipt to the hall."),
      description: text(
        "commands.receipt.save.description",
        "Posts a staff-approved receipt image to the configured hall.",
      ),
      permission: "manage_messages",
      scope: "guild",
      handler: async () => ({ content: "Choose an eligible receipt first.", ephemeral: true }),
    },
  ],
  settings: [
    {
      key: "receipts.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.receipts.enabled", "Enable receipts"),
      help: text(
        "settings.receipts.enabled.help",
        "Off by default because receipts persist images of deleted content.",
      ),
      scope: "guild",
      permission: "administrator",
    },
    {
      key: "receipts.hall_channel",
      type: "channel",
      schema: z.string().max(64).nullable(),
      defaultValue: null,
      label: text("settings.receipts.hall", "Receipt hall"),
      help: text("settings.receipts.hall.help", "Staff must have Manage Messages to post there."),
      scope: "guild",
      permission: "administrator",
    },
  ],
};
