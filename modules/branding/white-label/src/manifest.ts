import { z } from "zod";

import type { ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

export const whiteLabelManifest: ModuleManifest = {
  id: "white-label",
  name: text("modules.white_label.name", "Tenant bot identities"),
  description: text(
    "modules.white_label.description",
    "Operator-hosted branded bots with strict tenant and credential boundaries.",
  ),
  defaultEnabled: false,
  retention: {
    category: "tenant identity and encrypted credential metadata",
    stores: "configuration",
    retention:
      "Tenant data is retained for the configured grace period after deletion is scheduled.",
  },
  commands: [],
  settings: [
    {
      key: "white_label.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.white_label.enabled", "Enable tenant bots"),
      help: text(
        "settings.white_label.enabled.help",
        "Holding another owner's encrypted bot credential requires an operator security decision.",
      ),
      scope: "guild",
      sensitive: true,
    },
    {
      key: "white_label.max_servers",
      type: "number",
      schema: z.number().int().min(1).max(100),
      defaultValue: 20,
      label: text("settings.white_label.servers", "Maximum servers per tenant bot"),
      help: text(
        "settings.white_label.servers.help",
        "The bot leaves every server outside its allowlist.",
      ),
      scope: "guild",
      permission: "administrator",
    },
  ],
};
