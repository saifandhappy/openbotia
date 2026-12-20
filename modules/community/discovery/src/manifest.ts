import { z } from "zod";

import type { ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

export const discoveryManifest: ModuleManifest = {
  id: "discovery",
  name: text("modules.discovery.name", "Discovery"),
  description: text(
    "modules.discovery.description",
    "An opt-in public server directory with review and reporting.",
  ),
  defaultEnabled: false,
  retention: {
    category: "public listing, moderation, reports, and anonymous daily statistics",
    stores: "operational",
    retention: "Listings until removed; reports per the operator moderation-retention policy.",
  },
  commands: [
    {
      path: ["discovery", "status"],
      summary: text("commands.discovery.status.summary", "Show listing status."),
      description: text(
        "commands.discovery.status.description",
        "Shows review state, rank, and anonymous aggregate statistics.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: async () => ({
        content: "Discovery is disabled for this installation.",
        ephemeral: true,
      }),
    },
    {
      path: ["discovery", "remove"],
      summary: text("commands.discovery.remove.summary", "Remove a listing."),
      description: text(
        "commands.discovery.remove.description",
        "Takes the server listing down immediately.",
      ),
      permission: "administrator",
      scope: "guild",
      handler: async () => ({ content: "The listing was removed.", ephemeral: true }),
    },
  ],
  settings: [
    {
      key: "discovery.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.discovery.enabled", "Enable public discovery"),
      help: text(
        "settings.discovery.enabled.help",
        "Off by default. Requires moderation capacity and a takedown contact.",
      ),
      scope: "guild",
      permission: "administrator",
    },
    {
      key: "discovery.review_queue",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.discovery.review_queue", "Require operator review"),
      help: text(
        "settings.discovery.review_queue.help",
        "New and edited listings remain hidden until reviewed.",
      ),
      scope: "guild",
      permission: "administrator",
    },
    {
      key: "discovery.report_threshold",
      type: "number",
      schema: z.number().int().min(1).max(20),
      defaultValue: 3,
      label: text("settings.discovery.report_threshold", "Report hide threshold"),
      help: text(
        "settings.discovery.report_threshold.help",
        "A listing is hidden after this many distinct reports.",
      ),
      scope: "guild",
      permission: "administrator",
    },
  ],
};
