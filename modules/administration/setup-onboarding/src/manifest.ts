import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import type { SetupService } from "./service.js";
import { missingSetupPermissions } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

function service(context: CommandContext | EventContext): SetupService {
  const value = context.services["setup"];
  if (!value) {
    throw new Error("Setup is unavailable because no Discord setup adapter is configured.");
  }
  return value as SetupService;
}

function guildId(context: CommandContext): string {
  if (!context.guildId) throw new Error("Setup requires a server.");
  return context.guildId;
}

async function start(context: CommandContext) {
  const preset = String(context.args["preset"] ?? "minimal") as
    "minimal" | "community" | "gaming" | "support";
  const run = await service(context).plan(context.botId, guildId(context), context.actorId, preset);
  return {
    content: [
      `Setup plan ${run.id}. Nothing has been created yet.`,
      ...run.resources.map((resource) => `- ${resource.kind}: ${resource.name}`),
      "Confirm it with the returned plan id.",
    ].join("\n"),
    ephemeral: true,
  };
}

async function confirm(context: CommandContext) {
  const run = await service(context).confirm(
    context.botId,
    guildId(context),
    context.actorId,
    String(context.args["id"] ?? ""),
  );
  return {
    content: `Setup complete. Reused or created ${run.results.length} resources. Run id: ${run.id}`,
  };
}

async function status(context: CommandContext) {
  const current = await service(context).status(context.botId, guildId(context));
  return {
    content: current.configured
      ? "Setup is complete and its resources are present."
      : `Setup is incomplete${current.missing.length ? `: ${current.missing.join(", ")}` : "."}`,
    ephemeral: true,
  };
}

async function undo(context: CommandContext) {
  const result = await service(context).undo(
    context.botId,
    guildId(context),
    context.actorId,
    String(context.args["id"] ?? ""),
  );
  return {
    content: `Removed ${result.removed.length} unchanged resources; kept ${result.kept.length} reused or modified resources.`,
    ephemeral: true,
  };
}

async function prefix(context: CommandContext) {
  const value = context.args["value"] === undefined ? undefined : String(context.args["value"]);
  if (value === undefined) {
    const saved = await service(context).personalPrefix(context.botId, context.actorId);
    return { content: saved ? `Your personal prefix is ${saved}.` : "No personal prefix is set." };
  }
  await service(context).setPrefix(
    context.botId,
    context.actorId,
    value === "reset" ? null : value,
  );
  return { content: value === "reset" ? "Personal prefix removed." : "Personal prefix saved." };
}

async function permissionCheck(context: CommandContext) {
  const inventory = context.services["setupPermissionInventory"];
  if (
    !inventory ||
    typeof inventory !== "object" ||
    !Array.isArray((inventory as { required?: unknown }).required) ||
    !Array.isArray((inventory as { available?: unknown }).available)
  ) {
    throw new Error(
      "The Discord permission inventory is unavailable; no check was reported as passed.",
    );
  }
  const missing = missingSetupPermissions(
    inventory as { required: readonly string[]; available: readonly string[] },
  );
  return {
    content:
      missing.length === 0
        ? "All required bot permissions are available."
        : `Missing permissions: ${missing.join(", ")}.`,
    ephemeral: true,
  };
}

export const setupOnboardingManifest: ModuleManifest = {
  id: "setup-onboarding",
  name: text("modules.setup.name", "Setup and onboarding"),
  description: text(
    "modules.setup.description",
    "Plans, confirms and safely undoes initial server configuration.",
  ),
  defaultEnabled: true,
  intents: ["Guilds", "GuildMembers"],
  permissions: ["ManageGuild", "ManageChannels", "ManageRoles"],
  retention: {
    category: "setup progress",
    stores: "configuration",
    retention:
      "Retained while setup resources exist; completed run metadata is kept for safe undo.",
  },
  commands: [
    {
      path: ["setup", "start"],
      aliases: ["setup"],
      summary: text("commands.setup.start", "Start guided setup."),
      description: text(
        "commands.setup.start.description",
        "Creates a reviewable plan without side effects.",
      ),
      scope: "guild",
      permission: "administrator",
      arguments: [
        {
          name: "preset",
          type: "string",
          choices: ["minimal", "community", "gaming", "support"],
          description: text("args.preset", "Setup preset."),
        },
      ],
      handler: start,
    },
    {
      path: ["setup", "confirm"],
      summary: text("commands.setup.confirm", "Confirm a setup plan."),
      description: text(
        "commands.setup.confirm.description",
        "Applies one previously reviewed setup plan.",
      ),
      scope: "guild",
      permission: "administrator",
      arguments: [
        { name: "id", type: "string", required: true, description: text("args.id", "Plan id.") },
      ],
      handler: confirm,
    },
    {
      path: ["setup", "status"],
      summary: text("commands.setup.status", "Check setup."),
      description: text(
        "commands.setup.status.description",
        "Shows missing or changed setup resources.",
      ),
      scope: "guild",
      permission: "manage_server",
      handler: status,
    },
    {
      path: ["setup", "undo"],
      summary: text("commands.setup.undo", "Undo setup."),
      description: text(
        "commands.setup.undo.description",
        "Deletes only unchanged resources created by setup.",
      ),
      scope: "guild",
      permission: "administrator",
      arguments: [
        {
          name: "id",
          type: "string",
          required: true,
          description: text("args.id", "Completed run id."),
        },
      ],
      handler: undo,
    },
    {
      path: ["setup", "prefix"],
      aliases: ["prefix self"],
      summary: text("commands.setup.prefix", "Set a personal prefix."),
      description: text(
        "commands.setup.prefix.description",
        "Adds or resets a user-specific prefix.",
      ),
      scope: "guild",
      arguments: [
        { name: "value", type: "string", description: text("args.prefix", "Prefix or reset.") },
      ],
      handler: prefix,
    },
    {
      path: ["setup", "permissions-check"],
      aliases: ["permissions check"],
      summary: text("commands.setup.permissions", "Check bot permissions."),
      description: text(
        "commands.setup.permissions.description",
        "Lists permissions missing for enabled modules.",
      ),
      scope: "guild",
      permission: "manage_server",
      handler: permissionCheck,
    },
  ],
  settings: [
    {
      key: "setup.greeting_on_join",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.setup.greeting", "Greeting on bot join"),
      help: text(
        "settings.setup.greetingHelp",
        "Posts a single setup greeting after the bot joins.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "setup.owner_dm",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: true,
      label: text("settings.setup.ownerDm", "DM the owner"),
      help: text("settings.setup.ownerDmHelp", "Sends the owner an in-Discord setup prompt."),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "guildCreate",
      order: 10,
      handler: async (event, context) => {
        if (!context.guildId || !(event as { id?: string })?.id) return;
        const implementation = context.services["setupOnJoin"];
        if (implementation && typeof (implementation as { greet?: unknown }).greet === "function") {
          await (implementation as { greet(guildId: string): Promise<void> }).greet(
            context.guildId,
          );
        }
      },
    },
  ],
};
