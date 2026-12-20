import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface ScheduleCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["scheduledPosts"] as ScheduleCommandService | undefined;
  if (!service) {
    return {
      content: "Scheduled posts are unavailable: the durable job service is not configured.",
      ephemeral: true,
    };
  }
  return service.execute(operation, context);
}

function definition(
  path: CommandDefinition["path"],
  summary: string,
  withInput = false,
): CommandDefinition {
  return {
    path,
    summary: text(`commands.${path.join(".")}.summary`, summary),
    description: text(`commands.${path.join(".")}.description`, summary),
    scope: "guild",
    permission: "manage_messages",
    ...(withInput
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.schedule.input", "Operation arguments."),
              type: "string",
              required: true,
              rest: true,
            } as const,
          ],
        }
      : {}),
    handler: (context) => command(path.join("."), context),
  };
}

export const scheduledPostsManifest: ModuleManifest = {
  id: "scheduled-posts",
  name: text("modules.scheduled-posts.name", "Timers and scheduled posts"),
  description: text(
    "modules.scheduled-posts.description",
    "Persistent interval and calendar-based channel posts.",
  ),
  defaultEnabled: true,
  intents: ["guild_messages", "message_content"],
  permissions: ["send_messages", "manage_messages", "read_message_history"],
  retention: {
    category: "persistent message schedules and recent job results",
    stores: "operational",
    retention:
      "Active rows retained until deleted; terminal result rows retained 30 days by default.",
  },
  commands: [
    definition(["timer", "add"], "Add an interval timer.", true),
    definition(["timer", "remove"], "Remove an interval timer.", true),
    definition(["timer", "list"], "List interval timers."),
    definition(["timer", "view"], "View an interval timer.", true),
    definition(["timer", "activity"], "Require channel activity for a timer.", true),
    definition(["timer", "pause"], "Pause an interval timer.", true),
    definition(["timer", "resume"], "Resume an interval timer.", true),
    definition(["schedule", "add"], "Schedule a one-off post.", true),
    definition(["schedule", "repeat"], "Add a repeating calendar post.", true),
    definition(["schedule", "list"], "List scheduled posts."),
    definition(["schedule", "view"], "View a scheduled post.", true),
    definition(["schedule", "edit"], "Edit a scheduled post.", true),
    definition(["schedule", "cancel"], "Cancel a scheduled post.", true),
    {
      ...definition(["schedule", "timezone"], "Set the server calendar timezone.", true),
      permission: "manage_server",
    },
  ],
  settings: [
    {
      key: "schedule.timezone",
      type: "string",
      schema: z.string().min(1).max(64),
      defaultValue: "UTC",
      label: text("settings.schedule.timezone.label", "Schedule timezone"),
      help: text("settings.schedule.timezone.help", "IANA timezone for calendar rules."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "schedule.maximum_lateness_ms",
      type: "number",
      schema: z.number().int().min(0).max(86_400_000),
      defaultValue: 3_600_000,
      label: text("settings.schedule.lateness.label", "Maximum lateness"),
      help: text("settings.schedule.lateness.help", "Older posts are skipped and recorded."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "timers.min_interval_ms",
      type: "number",
      schema: z.number().int().min(60_000).max(86_400_000),
      defaultValue: 300_000,
      label: text("settings.timers.minimum.label", "Minimum timer interval"),
      help: text("settings.timers.minimum.help", "Protects channels from timer spam."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
