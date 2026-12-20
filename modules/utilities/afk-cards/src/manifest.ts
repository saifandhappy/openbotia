import { z } from "zod";

import type { ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

export const afkCardsManifest: ModuleManifest = {
  id: "afk-cards",
  name: text("modules.afk_cards.name", "AFK cards"),
  description: text("modules.afk_cards.description", "Custom image cards for AFK mention notices."),
  defaultEnabled: false,
  retention: {
    category: "member card preferences",
    stores: "configuration",
    retention: "Retained until reset or deleted by the member.",
  },
  commands: [
    {
      path: ["afk", "card", "edit"],
      aliases: ["afk card"],
      summary: text("commands.afk.card.summary", "Open the AFK card editor."),
      description: text(
        "commands.afk.card.description",
        "Customises the banner, theme, and optional listening line.",
      ),
      scope: "guild",
      handler: async () => ({
        content: "Use the dashboard to edit your AFK card.",
        ephemeral: true,
      }),
    },
    {
      path: ["afk", "card", "reset"],
      summary: text("commands.afk.card.reset.summary", "Reset your AFK card."),
      description: text(
        "commands.afk.card.reset.description",
        "Restores the default card without changing AFK state.",
      ),
      scope: "guild",
      handler: async () => ({ content: "Your AFK card was reset.", ephemeral: true }),
    },
  ],
  settings: [
    {
      key: "afk_cards.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.afk_cards.enabled", "Enable AFK cards"),
      help: text("settings.afk_cards.enabled.help", "Requires the hardened media renderer."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "afk_cards.listening",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.afk_cards.listening", "Show now-listening line"),
      help: text(
        "settings.afk_cards.listening.help",
        "Only shown when the member linked Last.fm and enabled the line.",
      ),
      scope: "member",
    },
  ],
};
