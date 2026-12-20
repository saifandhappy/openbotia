import { z } from "zod";

import type {
  CommandContext,
  CommandDefinition,
  CommandReply,
  ModuleManifest,
} from "@openbotia/core";

export interface WebhookCommandService {
  execute(operation: string, context: CommandContext): Promise<CommandReply | void>;
}

const text = (key: string, fallback: string) => ({ key, fallback });

async function command(operation: string, context: CommandContext): Promise<CommandReply | void> {
  const service = context.services["webhooks"] as WebhookCommandService | undefined;
  if (!service) {
    return {
      content:
        "Managed webhooks are unavailable: the Discord API and encryption key are not configured.",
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
    permission: "manage_webhooks",
    ...(withInput
      ? {
          arguments: [
            {
              name: "input",
              description: text("commands.webhook.input", "Operation arguments."),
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

export const webhooksManifest: ModuleManifest = {
  id: "webhooks",
  name: text("modules.webhooks.name", "Managed webhooks"),
  description: text(
    "modules.webhooks.description",
    "Staff-created webhook identities and the internal webhook pool.",
  ),
  defaultEnabled: true,
  permissions: ["manage_webhooks", "send_messages"],
  retention: {
    category: "managed webhook identities and sent-message indexes",
    stores: "operational",
    retention: "Retained until webhook deletion; scrubbed with server data.",
  },
  commands: [
    definition(["webhook", "create"], "Create a managed webhook.", true),
    definition(["webhook", "list"], "List managed webhooks."),
    definition(["webhook", "send"], "Send through a managed webhook.", true),
    definition(["webhook", "edit"], "Edit a managed webhook message.", true),
    definition(["webhook", "remove"], "Delete a managed webhook message.", true),
    definition(["webhook", "rename"], "Rename a managed webhook.", true),
    definition(["webhook", "avatar"], "Change a webhook avatar.", true),
    definition(["webhook", "move"], "Move a managed webhook.", true),
    definition(["webhook", "lock"], "Restrict senders by role.", true),
    definition(["webhook", "delete"], "Delete a managed webhook.", true),
  ],
  settings: [
    {
      key: "webhooks.max",
      type: "number",
      schema: z.number().int().min(0).max(1_000),
      defaultValue: 25,
      label: text("settings.webhooks.max.label", "Maximum managed webhooks"),
      help: text(
        "settings.webhooks.max.help",
        "Staff-created webhooks, excluding the internal pool.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "webhooks.protected_names",
      type: "array",
      schema: z.array(z.string().min(1).max(80)).max(100),
      defaultValue: ["Discord", "Clyde", "Wumpus"],
      label: text("settings.webhooks.protected.label", "Protected webhook names"),
      help: text("settings.webhooks.protected.help", "Names that must not be impersonated."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
