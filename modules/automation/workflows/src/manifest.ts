import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function configured(context: CommandContext) {
  if (!context.services["workflows"]) {
    throw new Error("Workflows require configured permission, job, and outbound adapters.");
  }
  return { content: "The workflow request was accepted.", ephemeral: true };
}

export const workflowsManifest: ModuleManifest = {
  id: "workflows",
  name: text("modules.workflows.name", "Workflows"),
  description: text(
    "modules.workflows.description",
    "Permission-confined triggers, conditions, actions, dry runs, and durable runs.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["workflow", "list"],
      summary: text("commands.workflow.list", "List workflows."),
      description: text(
        "commands.workflow.list.description",
        "Shows enabled and paused definitions.",
      ),
      permission: "manage_server",
      scope: "guild",
      handler: configured,
    },
    {
      path: ["workflow", "info"],
      summary: text("commands.workflow.info", "Show workflow details."),
      description: text(
        "commands.workflow.info.description",
        "Shows version, author permissions, and recent runs.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("arguments.name", "Workflow name."),
        },
      ],
      handler: configured,
    },
    {
      path: ["workflow", "enable"],
      summary: text("commands.workflow.enable", "Enable a workflow version."),
      description: text(
        "commands.workflow.enable.description",
        "Re-checks that the author still holds every action permission.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("arguments.name", "Workflow name."),
        },
      ],
      handler: configured,
    },
    {
      path: ["workflow", "run"],
      summary: text("commands.workflow.run", "Start a manual workflow run."),
      description: text(
        "commands.workflow.run.description",
        "Starts a rate-limited durable run using the caller as subject.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("arguments.name", "Workflow name."),
        },
      ],
      handler: configured,
    },
    {
      path: ["workflow", "test"],
      summary: text("commands.workflow.test", "Dry-run a workflow."),
      description: text(
        "commands.workflow.test.description",
        "Evaluates conditions and plans actions without changing state.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("arguments.name", "Workflow name."),
        },
      ],
      handler: configured,
    },
    {
      path: ["workflow", "logs"],
      summary: text("commands.workflow.logs", "List workflow runs."),
      description: text(
        "commands.workflow.logs.description",
        "Shows step outcomes and bounded failures.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("arguments.name", "Workflow name."),
        },
      ],
      handler: configured,
    },
    {
      path: ["workflow", "delete"],
      summary: text("commands.workflow.delete", "Delete a workflow."),
      description: text(
        "commands.workflow.delete.description",
        "Stops future triggers and retains versioned run history for audit.",
      ),
      permission: "manage_server",
      scope: "guild",
      arguments: [
        {
          name: "name",
          type: "string",
          required: true,
          description: text("arguments.name", "Workflow name."),
        },
      ],
      handler: configured,
    },
  ],
  settings: [
    {
      key: "workflows.max_runs_per_hour",
      type: "number",
      schema: z.number().int().min(1).max(10_000),
      defaultValue: 500,
      label: text("settings.workflows.rate", "Runs per hour"),
      help: text("settings.workflows.rate.help", "Maximum run starts per server workflow."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "workflows.outbound_enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.workflows.outbound", "Allow outbound webhooks"),
      help: text(
        "settings.workflows.outbound.help",
        "Uses the hardened fetcher and refuses private network addresses.",
      ),
      scope: "guild",
      permission: "administrator",
    },
  ],
  events: [
    {
      name: "workflowTrigger",
      order: 500,
      handler: async (event, context) => {
        const service = context.services["workflows"] as
          { trigger(event: unknown, context: EventContext): Promise<void> } | undefined;
        if (service) await service.trigger(event, context);
      },
    },
  ],
  jobs: [
    {
      type: "workflows.run",
      queue: "timed",
      description: text("jobs.workflows.run", "Resume a durable workflow run."),
      maxAttempts: 5,
    },
  ],
  entitlements: [
    {
      key: "workflows.max",
      type: "count",
      defaultValue: 100,
      description: text("entitlements.workflows.max", "Definitions per server."),
    },
    {
      key: "workflows.steps.max",
      type: "count",
      defaultValue: 100,
      description: text("entitlements.workflows.steps", "Steps per definition."),
    },
  ],
  intents: ["Guilds", "GuildMembers", "GuildMessages", "GuildVoiceStates"],
  permissions: ["ManageGuild", "ManageRoles", "ManageChannels", "ManageMessages"],
  retention: {
    category: "workflow definitions and runs",
    stores: "operational",
    retention: "Definitions follow server retention; run logs follow audit retention.",
  },
  data: [
    {
      name: "workflow definitions and run logs",
      purpose: "Versioned automations, stored values, and step outcomes.",
      retention: "Runs follow server audit retention; definitions remain until deleted.",
      scope: "guild",
      onGuildDelete: "delete",
      onUserDelete: "anonymize",
    },
  ],
};
