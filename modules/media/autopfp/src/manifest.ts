import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import { DEFAULT_AUTOPFP_POLICY, autopfpConfigured } from "./service.js";
import type { AutoPfpLibrary, AutoPfpPolicy } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

async function autoPfpStatus(context: CommandContext) {
  const library = context.services["autopfpLibrary"] as AutoPfpLibrary | undefined;
  const policy: AutoPfpPolicy = {
    ...DEFAULT_AUTOPFP_POLICY,
    legalReviewApproved: context.services["autopfpPolicyApproved"] === true,
  };
  return {
    content: autopfpConfigured(library, policy)
      ? "AutoPFP is configured with an approved rights-cleared library."
      : "AutoPFP is not configured. It requires policy approval and a rights-cleared library.",
    ephemeral: true,
  };
}

export const autopfpManifest: ModuleManifest = {
  id: "autopfp",
  name: text("modules.autopfp.name", "AutoPFP"),
  description: text(
    "modules.autopfp.description",
    "Policy-gated recurring posts from an operator-supplied, rights-cleared image library.",
  ),
  defaultEnabled: false,
  retention: {
    category: "AutoPFP feeds and image metadata",
    stores: "operational",
    retention: "Feeds remain with server data; recent image ids and reports are bounded.",
  },
  commands: [
    {
      path: ["autopfp", "add"],
      summary: text("commands.autopfp.add.summary", "Add an AutoPFP feed."),
      description: text(
        "commands.autopfp.add.description",
        "Requires an approved rights-cleared library.",
      ),
      scope: "guild",
      permission: "manage_server",
      cooldownMs: 10_000,
      handler: autoPfpStatus,
    },
    {
      path: ["autopfp", "list"],
      summary: text("commands.autopfp.list.summary", "List AutoPFP feeds."),
      description: text(
        "commands.autopfp.list.description",
        "Shows paused state and last delivery.",
      ),
      scope: "guild",
      permission: "manage_server",
      cooldownMs: 5_000,
      handler: autoPfpStatus,
    },
    {
      path: ["autopfp", "report"],
      summary: text("commands.autopfp.report.summary", "Report an image."),
      description: text(
        "commands.autopfp.report.description",
        "Immediately hides the image from all feeds.",
      ),
      scope: "guild",
      cooldownMs: 30_000,
      handler: autoPfpStatus,
    },
  ],
  settings: [
    {
      key: "autopfp.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.autopfp.enabled.label", "Enable AutoPFP"),
      help: text(
        "settings.autopfp.enabled.help",
        "Requires an approved, licensed operator library.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "autopfp.policy.legal_review_approved",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      sensitive: true,
      label: text("settings.autopfp.review.label", "Image policy approved"),
      help: text(
        "settings.autopfp.review.help",
        "Instance attestation that the library is lawful and safe.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "autopfp.interval_ms",
      type: "number",
      schema: z.number().int().min(DEFAULT_AUTOPFP_POLICY.minimumIntervalMs).max(86_400_000),
      defaultValue: DEFAULT_AUTOPFP_POLICY.minimumIntervalMs,
      label: text("settings.autopfp.interval.label", "Feed interval"),
      help: text("settings.autopfp.interval.help", "Cannot be faster than 100 seconds."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
