import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import { musicConfigured } from "./service.js";
import type { LavalinkAdapter } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

async function musicStatus(context: CommandContext) {
  const adapter = context.services["lavalink"] as LavalinkAdapter | undefined;
  return {
    content: musicConfigured(adapter, context.services["musicPolicyApproved"] === true)
      ? "Music is configured and ready."
      : "Music is not configured: an approved Lavalink node is required.",
    ephemeral: true,
  };
}

export const musicManifest: ModuleManifest = {
  id: "music",
  name: text("modules.music.name", "Music"),
  description: text(
    "modules.music.description",
    "Queue-based playback through an explicitly configured Lavalink node.",
  ),
  defaultEnabled: false,
  retention: {
    category: "music queues and playlists",
    stores: "operational",
    retention:
      "Queues survive restarts; play history is short-lived and playlists remain until deleted.",
  },
  commands: [
    {
      path: ["play"],
      summary: text("commands.music.play.summary", "Play an allowed audio source."),
      description: text("commands.music.play.description", "Resolves and queues approved tracks."),
      scope: "guild",
      cooldownMs: 3_000,
      handler: musicStatus,
    },
    {
      path: ["music", "pause"],
      aliases: ["pause"],
      summary: text("commands.music.pause.summary", "Pause the player."),
      description: text("commands.music.pause.description", "Pauses the current playback."),
      scope: "guild",
      cooldownMs: 1_000,
      handler: musicStatus,
    },
    {
      path: ["music", "queue"],
      aliases: ["queue"],
      summary: text("commands.music.queue.summary", "Show the music queue."),
      description: text("commands.music.queue.description", "Shows persisted queue state."),
      scope: "guild",
      cooldownMs: 3_000,
      handler: musicStatus,
    },
  ],
  settings: [
    {
      key: "music.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.music.enabled.label", "Enable music"),
      help: text("settings.music.enabled.help", "Requires an operator-approved Lavalink node."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "music.default_volume",
      type: "number",
      schema: z.number().int().min(0).max(150),
      defaultValue: 100,
      label: text("settings.music.volume.label", "Default volume"),
      help: text("settings.music.volume.help", "Player volume, capped at 150."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "music.stay_connected",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.music.stay.label", "Stay connected while idle"),
      help: text("settings.music.stay.help", "Also requires the instance entitlement."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
