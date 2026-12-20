import { z } from "zod";

import type { CommandContext, ModuleManifest, ModuleRetention } from "@openbotia/core";

import type { ActivityStatsService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });
const retention: ModuleRetention = {
  category: "activity counters",
  stores: "operational",
  retention: "Daily counters follow stats.history_days; no message content is stored.",
};

async function statsStatus(context: CommandContext) {
  const service = context.services["activityStats"] as ActivityStatsService | undefined;
  if (!service?.enabled) {
    return { content: "Activity statistics are disabled for this server.", ephemeral: true };
  }
  return { content: service.report(), ephemeral: context.transport === "slash" };
}

export const activityStatsManifest: ModuleManifest = {
  id: "activity-stats",
  name: text("modules.activityStats.name", "Activity statistics"),
  description: text(
    "modules.activityStats.description",
    "Opt-in aggregate message, voice, and growth statistics.",
  ),
  defaultEnabled: false,
  retention,
  intents: ["guild_messages", "guild_voice_states", "guild_members"],
  commands: [
    {
      path: ["stats", "show"],
      aliases: ["stats", "activity"],
      summary: text("commands.stats.summary", "Show server activity."),
      description: text(
        "commands.stats.description",
        "Shows aggregate activity without message content.",
      ),
      scope: "guild",
      cooldownMs: 10_000,
      handler: statsStatus,
    },
    {
      path: ["stats", "enable"],
      summary: text("commands.stats.enable.summary", "Enable activity tracking."),
      description: text(
        "commands.stats.enable.description",
        "Opts this server into aggregate tracking.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: statsStatus,
    },
    {
      path: ["stats", "disable"],
      summary: text("commands.stats.disable.summary", "Disable activity tracking."),
      description: text(
        "commands.stats.disable.description",
        "Stops activity capture for this server.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: statsStatus,
    },
  ],
  settings: [
    {
      key: "activity_stats.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.activityStats.enabled.label", "Track activity"),
      help: text("settings.activityStats.enabled.help", "Stores aggregate counters only."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "activity_stats.public_members",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.activityStats.publicMembers.label", "Show member statistics"),
      help: text(
        "settings.activityStats.publicMembers.help",
        "Allows members to view other members' totals.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "activity_stats.history_days",
      type: "number",
      schema: z.number().int().min(1).max(1_095),
      defaultValue: 60,
      label: text("settings.activityStats.historyDays.label", "History in days"),
      help: text(
        "settings.activityStats.historyDays.help",
        "Deletes older aggregate rows on maintenance.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
