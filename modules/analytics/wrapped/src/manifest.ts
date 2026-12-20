import { z } from "zod";

import type { ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

export const wrappedManifest: ModuleManifest = {
  id: "wrapped",
  name: text("modules.wrapped.name", "Year recap and awards"),
  description: text(
    "modules.wrapped.description",
    "Private member recaps, server recaps, and monthly member awards.",
  ),
  defaultEnabled: false,
  retention: {
    category: "cached recap and award history",
    stores: "operational",
    retention: "Cached recaps are replaced yearly; award history is retained with server data.",
  },
  commands: [
    {
      path: ["wrapped"],
      summary: text("commands.wrapped.summary", "Show your private yearly recap."),
      description: text(
        "commands.wrapped.description",
        "Shows a recap from existing statistics and never includes opted-out members.",
      ),
      scope: "guild",
      handler: async () => ({
        content: "Your recap is private until you explicitly share it.",
        ephemeral: true,
      }),
    },
    {
      path: ["awards"],
      summary: text("commands.awards.summary", "Show monthly award winners."),
      description: text(
        "commands.awards.description",
        "Shows current and historical winners for configured categories.",
      ),
      scope: "guild",
      handler: async () => ({ content: "Monthly awards are not enabled in this server." }),
    },
  ],
  settings: [
    {
      key: "wrapped.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.wrapped.enabled", "Enable yearly recap"),
      help: text("settings.wrapped.enabled.help", "Member recaps are private by default."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "awards.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.awards.enabled", "Enable monthly awards"),
      help: text(
        "settings.awards.enabled.help",
        "Uses opted-in statistics and anti-farming rules.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "wrapped.written_summary",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.wrapped.ai_summary", "Generate a written summary"),
      help: text(
        "settings.wrapped.ai_summary.help",
        "Optional AI text. Only numeric recap data is sent.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
