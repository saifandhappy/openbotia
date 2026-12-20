import { z } from "zod";

import type { ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

export const personaManifest: ModuleManifest = {
  id: "persona",
  name: text("modules.persona.name", "Bot persona"),
  description: text(
    "modules.persona.description",
    "Per-server bot profile, reply theme, and tone.",
  ),
  defaultEnabled: true,
  retention: {
    category: "server profile configuration",
    stores: "configuration",
    retention: "Retained with server configuration.",
  },
  commands: [
    {
      path: ["customize", "reset"],
      summary: text("commands.customize.reset.summary", "Reset the bot persona."),
      description: text(
        "commands.customize.reset.description",
        "Restores profile, theme, and tone defaults in one audited batch.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: async () => ({
        content: "The server bot profile has been reset.",
        ephemeral: true,
      }),
    },
    {
      path: ["customize", "view"],
      summary: text("commands.customize.view.summary", "View the bot persona."),
      description: text(
        "commands.customize.view.description",
        "Shows the bot profile and reply theme for this server.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: async () => ({
        content: "Open the dashboard to view the live persona preview.",
        ephemeral: true,
      }),
    },
  ],
  settings: [
    {
      key: "persona.profile_enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.persona.profile", "Per-server bot profile"),
      help: text("settings.persona.profile.help", "Controls nickname, avatar, banner, and bio."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "persona.theme",
      type: "choice",
      schema: z.enum(["default", "friendly", "minimal"]),
      defaultValue: "default",
      label: text("settings.persona.theme", "Reply theme"),
      help: text("settings.persona.theme.help", "The theme used for built-in replies."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "persona.tone",
      type: "choice",
      schema: z.enum(["neutral", "friendly", "terse"]),
      defaultValue: "neutral",
      label: text("settings.persona.tone", "Reply tone"),
      help: text("settings.persona.tone.help", "The message catalogue used for built-in text."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
