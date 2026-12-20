import { z } from "zod";

import type { ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

export const reskinManifest: ModuleManifest = {
  id: "reskin",
  name: text("modules.reskin.name", "Reskin"),
  description: text(
    "modules.reskin.description",
    "Personal name and avatar for one user's non-moderation replies.",
  ),
  defaultEnabled: false,
  retention: {
    category: "member reskin preferences",
    stores: "configuration",
    retention: "Retained until reset or the member requests erasure.",
  },
  commands: [
    {
      path: ["reskin", "on"],
      summary: text("commands.reskin.on.summary", "Enable your reskin."),
      description: text(
        "commands.reskin.on.description",
        "Uses your personal bot identity for allowed replies.",
      ),
      scope: "guild",
      handler: async () => ({ content: "Your reskin is enabled.", ephemeral: true }),
    },
    {
      path: ["reskin", "off"],
      summary: text("commands.reskin.off.summary", "Disable your reskin."),
      description: text(
        "commands.reskin.off.description",
        "Uses the normal bot identity without deleting saved preferences.",
      ),
      scope: "guild",
      handler: async () => ({ content: "Your reskin is disabled.", ephemeral: true }),
    },
  ],
  settings: [
    {
      key: "reskin.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.reskin.enabled", "Allow reskins"),
      help: text(
        "settings.reskin.enabled.help",
        "Only non-moderation replies may use a member reskin.",
      ),
      scope: "guild",
      permission: "administrator",
    },
    {
      key: "reskin.channels",
      type: "list",
      schema: z.array(z.string().min(1).max(64)).max(200),
      defaultValue: [],
      label: text("settings.reskin.channels", "Allowed channels"),
      help: text("settings.reskin.channels.help", "Empty means all channels."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
