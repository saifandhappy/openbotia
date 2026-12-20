import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import { dayInTimeZone } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

async function streakStatus(context: CommandContext) {
  const enabled = context.services["streaksEnabled"] === true;
  return {
    content: enabled
      ? "Streak tracking is enabled for this server."
      : "Streaks are off by default and have not been enabled.",
    ephemeral: context.transport === "slash",
  };
}

export const streaksManifest: ModuleManifest = {
  id: "streaks",
  name: text("modules.streaks.name", "Streaks"),
  description: text("modules.streaks.description", "Daily activity streaks and milestone roles."),
  defaultEnabled: false,
  retention: {
    category: "member activity streaks",
    stores: "operational",
    retention: "Retained with server data; reset and member erasure remove member rows.",
  },
  commands: [
    {
      path: ["streak", "show"],
      aliases: ["streak"],
      summary: text("commands.streak.summary", "Show a daily activity streak."),
      description: text("commands.streak.description", "Shows current and best streak values."),
      scope: "guild",
      cooldownMs: 3_000,
      handler: streakStatus,
    },
    {
      path: ["streak", "restore"],
      summary: text("commands.streak.restore.summary", "Restore a recent streak."),
      description: text(
        "commands.streak.restore.description",
        "Uses a monthly restore after a missed day.",
      ),
      scope: "guild",
      cooldownMs: 10_000,
      handler: streakStatus,
    },
    {
      path: ["streaks", "enable"],
      summary: text("commands.streaks.enable.summary", "Enable streaks."),
      description: text(
        "commands.streaks.enable.description",
        "Starts per-server daily streak tracking.",
      ),
      scope: "guild",
      permission: "manage_server",
      handler: streakStatus,
    },
  ],
  settings: [
    {
      key: "streaks.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.streaks.enabled.label", "Enable streaks"),
      help: text(
        "settings.streaks.enabled.help",
        "Tracks qualifying member activity by server day.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "streaks.required_messages",
      type: "number",
      schema: z.number().int().min(1).max(1_000),
      defaultValue: 1,
      label: text("settings.streaks.requiredMessages.label", "Messages required"),
      help: text("settings.streaks.requiredMessages.help", "Messages needed for one counted day."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "streaks.timezone",
      type: "string",
      schema: z.string().refine(isValidTimeZone),
      defaultValue: "UTC",
      label: text("settings.streaks.timezone.label", "Server timezone"),
      help: text("settings.streaks.timezone.help", "IANA timezone used for day boundaries."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};

function isValidTimeZone(timeZone: string): boolean {
  try {
    dayInTimeZone(new Date(0), timeZone);
    return true;
  } catch {
    return false;
  }
}
