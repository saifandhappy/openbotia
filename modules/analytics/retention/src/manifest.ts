import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function retentionStatus(context: CommandContext) {
  return {
    content:
      context.services["retentionEnabled"] === true
        ? "Retention insights are enabled."
        : "Retention insights are off by default.",
    ephemeral: true,
  };
}

export const retentionManifest: ModuleManifest = {
  id: "retention",
  name: text("modules.retention.name", "Retention insights"),
  description: text(
    "modules.retention.description",
    "Aggregate activation and retention reports for new members.",
  ),
  defaultEnabled: false,
  retention: {
    category: "retention cohort records",
    stores: "operational",
    retention:
      "Follows the activity statistics history limit; stores timestamps and invite source, not messages.",
  },
  commands: [
    {
      path: ["retention", "show"],
      aliases: ["retention"],
      summary: text("commands.retention.summary", "Show recent retention insights."),
      description: text(
        "commands.retention.description",
        "Shows aggregate cohort and funnel measures.",
      ),
      permission: "manage_server",
      scope: "guild",
      cooldownMs: 30_000,
      handler: retentionStatus,
    },
    {
      path: ["retention", "enable"],
      summary: text("commands.retention.enable.summary", "Enable retention insights."),
      description: text("commands.retention.enable.description", "Starts aggregate join tracking."),
      permission: "manage_server",
      scope: "guild",
      handler: retentionStatus,
    },
  ],
  settings: [
    {
      key: "retention.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.retention.enabled.label", "Enable retention insights"),
      help: text("settings.retention.enabled.help", "Stores join and activation timestamps."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "retention.digest.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.retention.digest.label", "Weekly retention digest"),
      help: text("settings.retention.digest.help", "Posts aggregate headline figures weekly."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
