import { z } from "zod";

import type { CommandContext, EventContext, ModuleManifest } from "@openbotia/core";

import { TicketService } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

export const TICKET_SERVICE = "tickets.service";

function service(context: CommandContext | EventContext): TicketService {
  const value = context.services[TICKET_SERVICE];
  if (!(value instanceof TicketService)) {
    throw new Error("The ticket service is not available.");
  }
  return value;
}

function target(context: CommandContext | EventContext) {
  if (!context.guildId) {
    throw new Error("This action is only available in a server.");
  }
  return { botId: context.botId, guildId: context.guildId };
}

export const ticketsManifest: ModuleManifest = {
  id: "tickets",
  name: text("modules.tickets.name", "Tickets"),
  description: text(
    "modules.tickets.description",
    "Private support channels and threads with claims and transcripts.",
  ),
  defaultEnabled: false,
  commands: [
    {
      path: ["ticket", "panel", "create"],
      summary: text("commands.ticket.panel.create.summary", "Create a ticket panel."),
      description: text("commands.ticket.panel.create.description", "Creates a panel record."),
      arguments: [
        {
          name: "name",
          description: text("commands.ticket.panel.name", "Panel name."),
          type: "string",
          required: true,
          maxLength: 64,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const panel = await service(context).createPanel(
          target(context),
          String(context.args["name"] ?? ""),
        );
        return { content: `Ticket panel \`${panel.id}\` created.`, ephemeral: true };
      },
    },
    {
      path: ["ticket", "type", "add"],
      summary: text("commands.ticket.type.add.summary", "Add a ticket type."),
      description: text("commands.ticket.type.add.description", "Adds an option to a panel."),
      arguments: [
        {
          name: "panel",
          description: text("commands.ticket.panel.id", "Panel id."),
          type: "string",
          required: true,
        },
        {
          name: "name",
          description: text("commands.ticket.type.name", "Type name."),
          type: "string",
          required: true,
        },
        {
          name: "mode",
          description: text("commands.ticket.type.mode", "Private channel or thread."),
          type: "string",
          choices: ["channel", "thread"],
        },
      ],
      flags: [
        {
          name: "open_limit",
          description: text("commands.ticket.type.limit", "Open tickets per member."),
          type: "number",
          min: 1,
          max: 20,
          defaultValue: 1,
        },
      ],
      permission: "manage_server",
      scope: "guild",
      handler: async (context) => {
        const type = await service(context).addType(
          target(context),
          String(context.args["panel"] ?? ""),
          {
            name: String(context.args["name"] ?? ""),
            staffRoleIds: [],
            categoryId: null,
            mode: context.args["mode"] === "thread" ? "thread" : "channel",
            form: [],
            openingScript: "",
            namingTemplate: "ticket-{ticket.id}",
            openLimit: Number(context.flags["open_limit"] ?? 1),
          },
        );
        return { content: `Ticket type \`${type.id}\` added.`, ephemeral: true };
      },
    },
    {
      path: ["ticket", "open"],
      summary: text("commands.ticket.open.summary", "Open a ticket."),
      description: text("commands.ticket.open.description", "Creates a private support space."),
      arguments: [
        {
          name: "panel",
          description: text("commands.ticket.panel.id", "Panel id."),
          type: "string",
          required: true,
        },
        {
          name: "type",
          description: text("commands.ticket.type.id", "Ticket type id."),
          type: "string",
          required: true,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        const ticket = await service(context).open(target(context), {
          panelId: String(context.args["panel"] ?? ""),
          typeId: String(context.args["type"] ?? ""),
          openerId: context.actorId,
        });
        return {
          content: `Ticket #${ticket.sequence} opened in <#${ticket.channelId}>.`,
          ephemeral: true,
        };
      },
    },
    {
      path: ["ticket", "claim"],
      summary: text("commands.ticket.claim.summary", "Claim a ticket."),
      description: text("commands.ticket.claim.description", "Assigns an open ticket to staff."),
      arguments: [
        {
          name: "ticket",
          description: text("commands.ticket.id", "Ticket id."),
          type: "string",
          required: true,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await service(context).claim(
          target(context),
          String(context.args["ticket"] ?? ""),
          context.actorId,
        );
        return { content: "Ticket claimed.", ephemeral: true };
      },
    },
    {
      path: ["ticket", "close"],
      summary: text("commands.ticket.close.summary", "Close a ticket."),
      description: text(
        "commands.ticket.close.description",
        "Closes and optionally transcribes a ticket.",
      ),
      arguments: [
        {
          name: "ticket",
          description: text("commands.ticket.id", "Ticket id."),
          type: "string",
          required: true,
        },
        {
          name: "reason",
          description: text("commands.ticket.close.reason", "Close reason."),
          type: "string",
          rest: true,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await service(context).close(
          target(context),
          String(context.args["ticket"] ?? ""),
          context.actorId,
          String(context.args["reason"] ?? ""),
        );
        return { content: "Ticket closed.", ephemeral: true };
      },
    },
    {
      path: ["ticket", "reopen"],
      summary: text("commands.ticket.reopen.summary", "Reopen a ticket."),
      description: text("commands.ticket.reopen.description", "Reopens a closed ticket."),
      arguments: [
        {
          name: "ticket",
          description: text("commands.ticket.id", "Ticket id."),
          type: "string",
          required: true,
        },
      ],
      scope: "guild",
      handler: async (context) => {
        await service(context).reopen(
          target(context),
          String(context.args["ticket"] ?? ""),
          context.actorId,
        );
        return { content: "Ticket reopened.", ephemeral: true };
      },
    },
    {
      path: ["ticket", "list"],
      summary: text("commands.ticket.list.summary", "List tickets."),
      description: text("commands.ticket.list.description", "Lists open or closed tickets."),
      arguments: [
        {
          name: "state",
          description: text("commands.ticket.state", "Ticket state."),
          type: "string",
          choices: ["open", "closed", "deleted"],
        },
      ],
      scope: "guild",
      handler: async (context) => {
        const raw = String(context.args["state"] ?? "");
        const state = raw === "open" || raw === "closed" || raw === "deleted" ? raw : undefined;
        const tickets = await service(context).list(target(context), state);
        return {
          content:
            tickets
              .map(
                (ticket) =>
                  `- #${ticket.sequence} \`${ticket.id}\` — ${ticket.state}, <@${ticket.openerId}>`,
              )
              .join("\n") || "No tickets matched.",
          ephemeral: true,
        };
      },
    },
  ],
  settings: [
    {
      key: "tickets.transcripts",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.tickets.transcripts.label", "Save transcripts"),
      help: text("settings.tickets.transcripts.help", "Stores a private transcript when closing."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "tickets.copy_attachments",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.tickets.attachments.label", "Copy attachments"),
      help: text(
        "settings.tickets.attachments.help",
        "Copies attachments into transcript storage.",
      ),
      scope: "guild",
      permission: "administrator",
    },
    {
      key: "tickets.transcript_retention_days",
      type: "number",
      schema: z.number().int().min(1).max(3_650),
      defaultValue: 90,
      label: text("settings.tickets.retention.label", "Transcript retention"),
      help: text(
        "settings.tickets.retention.help",
        "Days before closed-ticket transcripts expire.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "tickets.autoclose_minutes",
      type: "duration",
      schema: z.number().int().min(0).max(525_600),
      defaultValue: 0,
      label: text("settings.tickets.autoclose.label", "Automatic close"),
      help: text(
        "settings.tickets.autoclose.help",
        "Inactive minutes before closing; zero disables it.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
  events: [
    {
      name: "interaction.ticket.open",
      order: 500,
      handler: async (event, context) => {
        const interaction = event as {
          panelId?: string;
          typeId?: string;
          openerId?: string;
          answers?: Readonly<Record<string, string>>;
        };
        if (!interaction.panelId || !interaction.typeId || !interaction.openerId) {
          return;
        }
        await service(context).open(target(context), {
          panelId: interaction.panelId,
          typeId: interaction.typeId,
          openerId: interaction.openerId,
          ...(interaction.answers ? { answers: interaction.answers } : {}),
        });
      },
    },
    {
      name: "channel.deleted",
      order: 700,
      handler: async (event, context) => {
        const deleted = event as { channelId?: string };
        if (!deleted.channelId) {
          return;
        }
        const ticket = (await service(context).list(target(context), "open")).find(
          (candidate) => candidate.channelId === deleted.channelId,
        );
        if (ticket) {
          await service(context).delete(target(context), ticket.id, "system");
        }
      },
    },
  ],
  intents: ["Guilds", "GuildMessages"],
  permissions: ["ManageChannels", "ManageThreads", "SendMessages", "ReadMessageHistory"],
  retention: {
    category: "private support messages",
    stores: "message",
    retention: "Transcripts use the configured retention and tickets follow server retention.",
  },
};
