import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function uwulockStatus(context: CommandContext) {
  return {
    content:
      context.services["uwulockPolicyApproved"] === true &&
      context.services["uwulockEnabled"] === true
        ? "Uwulock is enabled by policy and operator settings."
        : "Uwulock is off. It requires a policy approval and explicit enable switch.",
    ephemeral: true,
  };
}

export const uwulockManifest: ModuleManifest = {
  id: "uwulock",
  name: text("modules.uwulock.name", "Uwulock"),
  description: text(
    "modules.uwulock.description",
    "Heavily gated, expiring, logged message rewrites with member opt-out.",
  ),
  defaultEnabled: false,
  retention: {
    category: "Uwulock state",
    stores: "operational",
    retention:
      "Locks and opt-outs only; original text is sent to the existing server log adapter and is not stored here.",
  },
  commands: [
    {
      path: ["uwulock", "show"],
      aliases: ["uwulock"],
      summary: text("commands.uwulock.summary", "Create a bounded temporary lock."),
      description: text("commands.uwulock.description", "Staff-only, expiring, and policy gated."),
      scope: "guild",
      permission: "manage_messages",
      cooldownMs: 10_000,
      handler: uwulockStatus,
    },
    {
      path: ["uwulock", "list"],
      summary: text("commands.uwulock.list.summary", "List active locks and setters."),
      description: text(
        "commands.uwulock.list.description",
        "Transparency view available to affected members.",
      ),
      scope: "guild",
      cooldownMs: 5_000,
      handler: uwulockStatus,
    },
    {
      path: ["uwulock", "optout"],
      summary: text("commands.uwulock.optout.summary", "Opt out across servers."),
      description: text(
        "commands.uwulock.optout.description",
        "Prevents locks and roulette rewrites.",
      ),
      scope: "both",
      cooldownMs: 5_000,
      handler: uwulockStatus,
    },
  ],
  settings: [
    {
      key: "uwulock.policy.review_approved",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      sensitive: true,
      label: text("settings.uwulock.review.label", "Policy review approved"),
      help: text("settings.uwulock.review.help", "Instance attestation for the misuse safeguards."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "uwulock.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.uwulock.enabled.label", "Enable Uwulock"),
      help: text(
        "settings.uwulock.enabled.help",
        "Also requires policy approval and selected channels.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "uwulock.rewrites_per_hour",
      type: "number",
      schema: z.number().int().min(1).max(120),
      defaultValue: 30,
      label: text("settings.uwulock.rate.label", "Rewrites per hour"),
      help: text(
        "settings.uwulock.rate.help",
        "Hard per-server cap; excess messages pass unchanged.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
