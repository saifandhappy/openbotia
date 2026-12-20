import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import { lastFmConfigured } from "./service.js";
import type { LastFmProvider } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

async function lastFmStatus(context: CommandContext) {
  const provider = context.services["lastfmProvider"] as LastFmProvider | undefined;
  return {
    content: lastFmConfigured(provider)
      ? "Last.fm is configured."
      : "Last.fm is not configured: an operator API key is required.",
    ephemeral: true,
  };
}

export const lastFmManifest: ModuleManifest = {
  id: "lastfm",
  name: text("modules.lastfm.name", "Last.fm"),
  description: text(
    "modules.lastfm.description",
    "Official Last.fm listening profiles, rankings, and charts.",
  ),
  defaultEnabled: false,
  retention: {
    category: "listening profile index",
    stores: "operational",
    retention:
      "Linked account and cached play index remain until unlink or erasure; responses are briefly cached.",
  },
  commands: [
    {
      path: ["fm", "set"],
      summary: text("commands.lastfm.set.summary", "Link a Last.fm username."),
      description: text(
        "commands.lastfm.set.description",
        "Links a username without a session key.",
      ),
      scope: "guild",
      cooldownMs: 5_000,
      handler: lastFmStatus,
    },
    {
      path: ["fm", "now"],
      aliases: ["fm", "np"],
      summary: text("commands.lastfm.now.summary", "Show current or last track."),
      description: text(
        "commands.lastfm.now.description",
        "Shows an attributed official API response.",
      ),
      scope: "guild",
      cooldownMs: 2_000,
      handler: lastFmStatus,
    },
    {
      path: ["fm", "chart"],
      summary: text("commands.lastfm.chart.summary", "Build an album chart."),
      description: text(
        "commands.lastfm.chart.description",
        "Submits cover assembly to the media queue.",
      ),
      scope: "guild",
      cooldownMs: 10_000,
      handler: lastFmStatus,
    },
  ],
  settings: [
    {
      key: "lastfm.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.lastfm.enabled.label", "Enable Last.fm"),
      help: text("settings.lastfm.enabled.help", "Requires an operator-owned Last.fm API key."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "lastfm.privacy",
      type: "choice",
      schema: z.enum(["public", "server", "private"]),
      defaultValue: "server",
      label: text("settings.lastfm.privacy.label", "Listening privacy"),
      help: text("settings.lastfm.privacy.help", "Controls rankings and profile visibility."),
      scope: "user",
    },
    {
      key: "lastfm.crown_threshold",
      type: "number",
      schema: z.number().int().min(1).max(10_000),
      defaultValue: 30,
      label: text("settings.lastfm.threshold.label", "Crown play threshold"),
      help: text("settings.lastfm.threshold.help", "Minimum plays needed to hold a server crown."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
