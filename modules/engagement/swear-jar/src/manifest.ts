import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function swearJarStatus(context: CommandContext) {
  return {
    content:
      context.services["swearJarEnabled"] === true
        ? "The swear jar is counting configured words."
        : "The swear jar is disabled and deletes nothing.",
    ephemeral: true,
  };
}

export const swearJarManifest: ModuleManifest = {
  id: "swear-jar",
  name: text("modules.swearJar.name", "Swear jar"),
  description: text(
    "modules.swearJar.description",
    "Opt-in word counters with no moderation or deletion side effects.",
  ),
  defaultEnabled: false,
  retention: {
    category: "swear jar counts",
    stores: "operational",
    retention: "Counts only; no message content. Member reset and erasure delete personal counts.",
  },
  commands: [
    {
      path: ["swearjar", "show"],
      aliases: ["swearjar"],
      summary: text("commands.swearJar.summary", "Show a member's swear jar count."),
      description: text(
        "commands.swearJar.description",
        "Shows aggregate counts without message content.",
      ),
      scope: "guild",
      cooldownMs: 3_000,
      handler: swearJarStatus,
    },
    {
      path: ["swearjar", "enable"],
      summary: text("commands.swearJar.enable.summary", "Enable the swear jar."),
      description: text(
        "commands.swearJar.enable.description",
        "Turns on non-moderating word counters.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: swearJarStatus,
    },
    {
      path: ["swearjar", "optout"],
      summary: text("commands.swearJar.optout.summary", "Stop personal counting."),
      description: text(
        "commands.swearJar.optout.description",
        "Removes the member from counting and leaderboards.",
      ),
      scope: "guild",
      cooldownMs: 3_000,
      handler: swearJarStatus,
    },
  ],
  settings: [
    {
      key: "swear_jar.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.swearJar.enabled.label", "Enable swear jar"),
      help: text(
        "settings.swearJar.enabled.help",
        "Counts words without deleting or editing messages.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "swear_jar.fine",
      type: "number",
      schema: z.number().int().min(0).max(1_000_000),
      defaultValue: 0,
      label: text("settings.swearJar.fine.label", "Play-money fine"),
      help: text(
        "settings.swearJar.fine.help",
        "Uses wallet funds only and requires an economy adapter.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "swear_jar.alert",
      type: "choice",
      schema: z.enum(["off", "react", "reply"]),
      defaultValue: "react",
      label: text("settings.swearJar.alert.label", "Count alert"),
      help: text("settings.swearJar.alert.help", "Alerts are rate-limited per member."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
