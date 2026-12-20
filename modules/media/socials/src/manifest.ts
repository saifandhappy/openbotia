import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import type { SocialProviderRegistry } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

async function socialsStatus(context: CommandContext) {
  const registry = context.services["socialRegistry"] as SocialProviderRegistry | undefined;
  const available = registry?.configuredNames() ?? [];
  return {
    content:
      available.length > 0
        ? `Configured social providers: ${available.join(", ")}.`
        : "Socials are not configured: no approved provider is available.",
    ephemeral: true,
  };
}

export const socialsManifest: ModuleManifest = {
  id: "socials",
  name: text("modules.socials.name", "Social lookups and feeds"),
  description: text(
    "modules.socials.description",
    "Official API and public-feed adapters for lookups, feeds, and safe link cards.",
  ),
  defaultEnabled: false,
  retention: {
    category: "feed cursors and public social metadata",
    stores: "operational",
    retention: "Feed state remains with server data; provider responses are briefly cached.",
  },
  commands: [
    {
      path: ["social", "lookup"],
      summary: text(
        "commands.socials.lookup.summary",
        "Look up a supported public profile or post.",
      ),
      description: text(
        "commands.socials.lookup.description",
        "Uses an approved configured adapter.",
      ),
      scope: "guild",
      cooldownMs: 5_000,
      handler: socialsStatus,
    },
    {
      path: ["feed", "add"],
      summary: text("commands.socials.feedAdd.summary", "Follow a social feed."),
      description: text(
        "commands.socials.feedAdd.description",
        "Adds a durable feed subscription.",
      ),
      permission: "manage_server",
      scope: "guild",
      cooldownMs: 5_000,
      handler: socialsStatus,
    },
    {
      path: ["feed", "list"],
      summary: text("commands.socials.feedList.summary", "List feed subscriptions."),
      description: text("commands.socials.feedList.description", "Shows cursor and health state."),
      permission: "manage_server",
      scope: "guild",
      cooldownMs: 5_000,
      handler: socialsStatus,
    },
  ],
  settings: [
    {
      key: "socials.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.socials.enabled.label", "Enable socials"),
      help: text(
        "settings.socials.enabled.help",
        "Requires an official API or published feed adapter.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "socials.repost.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.socials.repost.label", "Rich link reposting"),
      help: text("settings.socials.repost.help", "Embeds and links back; never reuploads media."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "socials.feed.max",
      type: "number",
      schema: z.number().int().min(1).max(100),
      defaultValue: 20,
      label: text("settings.socials.feeds.label", "Maximum feeds"),
      help: text("settings.socials.feeds.help", "Feed subscription cap for this server."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
