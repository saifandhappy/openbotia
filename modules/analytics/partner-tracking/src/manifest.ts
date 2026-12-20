import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import type { InviteResolver } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

async function partnerStatus(context: CommandContext) {
  const resolver = context.services["inviteResolver"] as InviteResolver | undefined;
  return {
    content: resolver?.configured()
      ? "Partner invite verification is available."
      : "Partner tracking is off or invite resolution is not configured.",
    ephemeral: true,
  };
}

export const partnerTrackingManifest: ModuleManifest = {
  id: "partner-tracking",
  name: text("modules.partnerTracking.name", "Partner tracking"),
  description: text(
    "modules.partnerTracking.description",
    "Verified Discord partnership adverts and configurable manager rewards.",
  ),
  defaultEnabled: false,
  retention: {
    category: "partnership records",
    stores: "operational",
    retention: "Manager, message, invite preview, and timestamp remain with the server's data.",
  },
  commands: [
    {
      path: ["partner", "stats"],
      summary: text("commands.partner.stats.summary", "Show partnership totals."),
      description: text(
        "commands.partner.stats.description",
        "Ranks managers from verified records.",
      ),
      scope: "guild",
      cooldownMs: 5_000,
      handler: partnerStatus,
    },
    {
      path: ["partner", "enable"],
      summary: text("commands.partner.enable.summary", "Enable partner tracking."),
      description: text(
        "commands.partner.enable.description",
        "Starts counting in configured channels.",
      ),
      scope: "guild",
      permission: "manage_server",
      handler: partnerStatus,
    },
    {
      path: ["partner", "history"],
      summary: text("commands.partner.history.summary", "Show partner records."),
      description: text(
        "commands.partner.history.description",
        "Shows verified and unverified records.",
      ),
      scope: "guild",
      permission: "manage_server",
      cooldownMs: 5_000,
      handler: partnerStatus,
    },
  ],
  settings: [
    {
      key: "partner_tracking.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.partner.enabled.label", "Enable partner tracking"),
      help: text(
        "settings.partner.enabled.help",
        "Counts verified adverts in configured channels.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "partner_tracking.cooldown_ms",
      type: "number",
      schema: z
        .number()
        .int()
        .min(60_000)
        .max(30 * 86_400_000),
      defaultValue: 7 * 86_400_000,
      label: text("settings.partner.cooldown.label", "Repeat cooldown"),
      help: text("settings.partner.cooldown.help", "Prevents the same partner from farming."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "partner_tracking.xp",
      type: "number",
      schema: z.number().int().min(0).max(1_000_000),
      defaultValue: 0,
      label: text("settings.partner.xp.label", "XP per partnership"),
      help: text("settings.partner.xp.help", "Requires the level reward adapter."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
