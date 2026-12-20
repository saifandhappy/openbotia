import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import type { EconomyPolicy } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

async function economyStatus(context: CommandContext) {
  const policy = context.services["economyPolicy"] as EconomyPolicy | undefined;
  return {
    content:
      policy && policy.policyReviewApproved && !policy.realWorldValue
        ? "The play-money economy is enabled by the instance operator."
        : "Economy is off until the no-real-value policy review is approved.",
    ephemeral: true,
  };
}

export const economyManifest: ModuleManifest = {
  id: "economy",
  name: text("modules.economy.name", "Economy"),
  description: text(
    "modules.economy.description",
    "Policy-gated play-money ledger, shop, and provably deterministic games.",
  ),
  defaultEnabled: false,
  retention: {
    category: "play-money ledger",
    stores: "operational",
    retention:
      "Append-only ledger and inventory remain with user data; account erasure anonymises required summaries.",
  },
  commands: [
    {
      path: ["eco", "balance"],
      aliases: ["balance"],
      summary: text("commands.economy.balance.summary", "Show play-money balance."),
      description: text(
        "commands.economy.balance.description",
        "Shows wallet and bank with no real value.",
      ),
      scope: "guild",
      cooldownMs: 3_000,
      handler: economyStatus,
    },
    {
      path: ["eco", "pay"],
      aliases: ["pay"],
      summary: text("commands.economy.pay.summary", "Transfer play money."),
      description: text(
        "commands.economy.pay.description",
        "Uses one atomic balanced ledger transaction.",
      ),
      scope: "guild",
      cooldownMs: 5_000,
      handler: economyStatus,
    },
    {
      path: ["eco", "exclude"],
      summary: text("commands.economy.exclude.summary", "Self-exclude from games."),
      description: text(
        "commands.economy.exclude.description",
        "Creates an exclusion that cannot be shortened.",
      ),
      scope: "guild",
      cooldownMs: 5_000,
      handler: economyStatus,
    },
  ],
  settings: [
    {
      key: "economy.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.economy.enabled.label", "Enable economy"),
      help: text(
        "settings.economy.enabled.help",
        "Play money only; it never has real-world value.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "economy.games.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.economy.games.label", "Enable economy games"),
      help: text("settings.economy.games.help", "Requires the instance policy approval switch."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "economy.policy.review_approved",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      sensitive: true,
      label: text("settings.economy.policy.label", "Policy review approved"),
      help: text(
        "settings.economy.policy.help",
        "Instance operator attestation for simulated games.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
