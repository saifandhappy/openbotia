import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface TicketTarget {
  botId: string;
  guildId: string;
}

export type TicketState = "open" | "closed" | "deleted";
export type TicketPriority = "low" | "normal" | "high";

export interface TicketPanel {
  id: string;
  botId: string;
  guildId: string;
  name: string;
  channelId: string | null;
  messageId: string | null;
  messageScript: string;
  createdAt: Date;
}

export interface TicketFormQuestion {
  id: string;
  label: string;
  required: boolean;
  maxLength: number;
}

export interface TicketType {
  id: string;
  panelId: string;
  name: string;
  staffRoleIds: readonly string[];
  categoryId: string | null;
  mode: "channel" | "thread";
  form: readonly TicketFormQuestion[];
  openingScript: string;
  namingTemplate: string;
  openLimit: number;
}

export interface Ticket {
  id: string;
  botId: string;
  guildId: string;
  panelId: string;
  typeId: string;
  sequence: number;
  openerId: string;
  channelId: string;
  state: TicketState;
  priority: TicketPriority;
  claimedBy: string | null;
  closeReason: string | null;
  openedAt: Date;
  lastActivityAt: Date;
  warnedAt: Date | null;
  closedAt: Date | null;
}

export interface TicketNote {
  id: string;
  ticketId: string;
  authorId: string;
  body: string;
  createdAt: Date;
}

export interface TicketTranscript {
  id: string;
  ticketId: string;
  openerId: string;
  staffRoleIds: readonly string[];
  document: string;
  objectKey: string | null;
  createdAt: Date;
  expiresAt: Date;
}

export interface TicketBlacklistEntry {
  memberId: string;
  reason: string | null;
  createdAt: Date;
}

export interface TicketStore {
  panels(target: TicketTarget): Promise<readonly TicketPanel[]>;
  panel(target: TicketTarget, id: string): Promise<TicketPanel | undefined>;
  savePanel(panel: TicketPanel): Promise<void>;
  removePanel(target: TicketTarget, id: string): Promise<boolean>;
  types(target: TicketTarget, panelId: string): Promise<readonly TicketType[]>;
  type(target: TicketTarget, id: string): Promise<TicketType | undefined>;
  saveType(type: TicketType, target: TicketTarget): Promise<void>;
  tickets(target: TicketTarget): Promise<readonly Ticket[]>;
  ticket(target: TicketTarget, id: string): Promise<Ticket | undefined>;
  openTickets(target: TicketTarget, openerId: string, typeId: string): Promise<readonly Ticket[]>;
  saveTicket(ticket: Ticket): Promise<void>;
  nextSequence(target: TicketTarget): Promise<number>;
  blacklist(target: TicketTarget, memberId: string): Promise<TicketBlacklistEntry | undefined>;
  setBlacklist(
    target: TicketTarget,
    entry: TicketBlacklistEntry | undefined,
    memberId: string,
  ): Promise<void>;
  addNote(note: TicketNote, target: TicketTarget): Promise<void>;
  notes(target: TicketTarget, ticketId: string): Promise<readonly TicketNote[]>;
  addTranscript(transcript: TicketTranscript, target: TicketTarget): Promise<void>;
  transcripts(target: TicketTarget): Promise<readonly TicketTranscript[]>;
  removeTranscript(target: TicketTarget, id: string): Promise<boolean>;
}

export interface TicketConfiguration {
  transcripts: boolean;
  copyAttachments: boolean;
  transcriptRetentionDays: number;
  openerMayClose: boolean;
  autocloseMinutes: number | null;
  warningMinutes: number;
}

export const DEFAULT_TICKET_CONFIGURATION: TicketConfiguration = {
  transcripts: false,
  copyAttachments: false,
  transcriptRetentionDays: 90,
  openerMayClose: true,
  autocloseMinutes: null,
  warningMinutes: 60,
};

export interface TicketConfigurationAdapter {
  read(target: TicketTarget): Promise<TicketConfiguration>;
}

export interface TicketLimitAdapter {
  maximumPanels(target: TicketTarget): Promise<number>;
  maximumTypes(target: TicketTarget, panelId: string): Promise<number>;
}

export interface TicketDiscordAdapter {
  isStaff(target: TicketTarget, memberId: string, type: TicketType): Promise<boolean>;
  createSpace(
    target: TicketTarget,
    type: TicketType,
    ticket: Ticket,
    answers: Readonly<Record<string, string>>,
  ): Promise<string>;
  updateAccess(
    target: TicketTarget,
    ticket: Ticket,
    type: TicketType,
    openerHasAccess: boolean,
  ): Promise<void>;
  announceOpening(target: TicketTarget, ticket: Ticket, type: TicketType): Promise<void>;
  deleteSpace(target: TicketTarget, ticket: Ticket): Promise<void>;
  captureTranscript(
    target: TicketTarget,
    ticket: Ticket,
    includeAttachments: boolean,
  ): Promise<{ document: string; objectKey: string | null }>;
  warnAutoclose(target: TicketTarget, ticket: Ticket): Promise<void>;
}

export interface OpenTicketInput {
  panelId: string;
  typeId: string;
  openerId: string;
  answers?: Readonly<Record<string, string>>;
  now?: Date;
}

export class MemoryTicketStore implements TicketStore {
  private readonly panelRecords = new Map<string, TicketPanel>();
  private readonly typeRecords = new Map<string, TicketType & { targetKey: string }>();
  private readonly ticketRecords = new Map<string, Ticket>();
  private readonly blacklistRecords = new Map<string, TicketBlacklistEntry>();
  private readonly noteRecords = new Map<string, TicketNote[]>();
  private readonly transcriptRecords = new Map<string, TicketTranscript>();
  private readonly sequences = new Map<string, number>();

  async panels(target: TicketTarget): Promise<readonly TicketPanel[]> {
    return [...this.panelRecords.values()].filter(sameTarget(target)).map(clonePanel);
  }

  async panel(target: TicketTarget, id: string): Promise<TicketPanel | undefined> {
    const panel = this.panelRecords.get(id);
    return panel && sameTarget(target)(panel) ? clonePanel(panel) : undefined;
  }

  async savePanel(panel: TicketPanel): Promise<void> {
    this.panelRecords.set(panel.id, clonePanel(panel));
  }

  async removePanel(target: TicketTarget, id: string): Promise<boolean> {
    if (!(await this.panel(target, id))) {
      return false;
    }
    return this.panelRecords.delete(id);
  }

  async types(target: TicketTarget, panelId: string): Promise<readonly TicketType[]> {
    return [...this.typeRecords.values()]
      .filter((type) => type.targetKey === targetKey(target) && type.panelId === panelId)
      .map(cloneType);
  }

  async type(target: TicketTarget, id: string): Promise<TicketType | undefined> {
    const type = this.typeRecords.get(id);
    return type && type.targetKey === targetKey(target) ? cloneType(type) : undefined;
  }

  async saveType(type: TicketType, target: TicketTarget): Promise<void> {
    this.typeRecords.set(type.id, {
      ...cloneType(type),
      targetKey: targetKey(target),
    });
  }

  async tickets(target: TicketTarget): Promise<readonly Ticket[]> {
    return [...this.ticketRecords.values()].filter(sameTarget(target)).map(cloneTicket);
  }

  async ticket(target: TicketTarget, id: string): Promise<Ticket | undefined> {
    const ticket = this.ticketRecords.get(id);
    return ticket && sameTarget(target)(ticket) ? cloneTicket(ticket) : undefined;
  }

  async openTickets(
    target: TicketTarget,
    openerId: string,
    typeId: string,
  ): Promise<readonly Ticket[]> {
    return [...this.ticketRecords.values()]
      .filter(
        (ticket) =>
          sameTarget(target)(ticket) &&
          ticket.openerId === openerId &&
          ticket.typeId === typeId &&
          ticket.state === "open",
      )
      .map(cloneTicket);
  }

  async saveTicket(ticket: Ticket): Promise<void> {
    this.ticketRecords.set(ticket.id, cloneTicket(ticket));
  }

  async nextSequence(target: TicketTarget): Promise<number> {
    const key = targetKey(target);
    const next = (this.sequences.get(key) ?? 0) + 1;
    this.sequences.set(key, next);
    return next;
  }

  async blacklist(
    target: TicketTarget,
    memberId: string,
  ): Promise<TicketBlacklistEntry | undefined> {
    const entry = this.blacklistRecords.get(`${targetKey(target)}:${memberId}`);
    return entry ? cloneBlacklist(entry) : undefined;
  }

  async setBlacklist(
    target: TicketTarget,
    entry: TicketBlacklistEntry | undefined,
    memberId: string,
  ): Promise<void> {
    const key = `${targetKey(target)}:${memberId}`;
    if (entry) {
      this.blacklistRecords.set(key, cloneBlacklist(entry));
    } else {
      this.blacklistRecords.delete(key);
    }
  }

  async addNote(note: TicketNote, target: TicketTarget): Promise<void> {
    if (!(await this.ticket(target, note.ticketId))) {
      throw new Error("The note refers to a missing ticket.");
    }
    const notes = this.noteRecords.get(note.ticketId) ?? [];
    notes.push(cloneNote(note));
    this.noteRecords.set(note.ticketId, notes);
  }

  async notes(target: TicketTarget, ticketId: string): Promise<readonly TicketNote[]> {
    if (!(await this.ticket(target, ticketId))) {
      return [];
    }
    return (this.noteRecords.get(ticketId) ?? []).map(cloneNote);
  }

  async addTranscript(transcript: TicketTranscript, target: TicketTarget): Promise<void> {
    if (!(await this.ticket(target, transcript.ticketId))) {
      throw new Error("The transcript refers to a missing ticket.");
    }
    this.transcriptRecords.set(transcript.id, cloneTranscript(transcript));
  }

  async transcripts(target: TicketTarget): Promise<readonly TicketTranscript[]> {
    const ticketIds = new Set((await this.tickets(target)).map((ticket) => ticket.id));
    return [...this.transcriptRecords.values()]
      .filter((transcript) => ticketIds.has(transcript.ticketId))
      .map(cloneTranscript);
  }

  async removeTranscript(target: TicketTarget, id: string): Promise<boolean> {
    const transcript = this.transcriptRecords.get(id);
    if (!transcript || !(await this.ticket(target, transcript.ticketId))) {
      return false;
    }
    return this.transcriptRecords.delete(id);
  }
}

export class TicketService {
  private readonly store: TicketStore;
  private readonly configuration: TicketConfigurationAdapter;
  private readonly limits: TicketLimitAdapter;
  private readonly discord: TicketDiscordAdapter;

  constructor(
    store: TicketStore,
    configuration: TicketConfigurationAdapter,
    limits: TicketLimitAdapter,
    discord: TicketDiscordAdapter,
  ) {
    this.store = store;
    this.configuration = configuration;
    this.limits = limits;
    this.discord = discord;
  }

  async createPanel(target: TicketTarget, nameInput: string): Promise<TicketPanel> {
    const name = validateName(nameInput, "panel");
    const panels = await this.store.panels(target);
    if (panels.length >= (await this.limits.maximumPanels(target))) {
      throw new Error("This server reached its ticket-panel limit.");
    }
    if (panels.some((panel) => panel.name === name)) {
      throw new Error("A ticket panel with that name already exists.");
    }
    const panel: TicketPanel = {
      id: crypto.randomUUID(),
      ...target,
      name,
      channelId: null,
      messageId: null,
      messageScript: "",
      createdAt: new Date(),
    };
    await this.store.savePanel(panel);
    return clonePanel(panel);
  }

  async addType(
    target: TicketTarget,
    panelId: string,
    input: Omit<TicketType, "id" | "panelId">,
  ): Promise<TicketType> {
    await this.requirePanel(target, panelId);
    const name = validateName(input.name, "ticket type");
    const existing = await this.store.types(target, panelId);
    if (existing.length >= (await this.limits.maximumTypes(target, panelId))) {
      throw new Error("This panel reached its ticket-type limit.");
    }
    if (existing.some((type) => type.name === name)) {
      throw new Error("That ticket type already exists on this panel.");
    }
    if (input.form.length > 5) {
      throw new Error("Discord modals support at most five ticket questions.");
    }
    if (!Number.isInteger(input.openLimit) || input.openLimit < 1 || input.openLimit > 20) {
      throw new Error("The open-ticket limit must be from 1 to 20.");
    }
    for (const question of input.form) {
      if (
        question.id.length === 0 ||
        question.label.length === 0 ||
        question.maxLength < 1 ||
        question.maxLength > 4_000
      ) {
        throw new Error("Every ticket question needs an id, label and valid length.");
      }
    }
    const type: TicketType = {
      id: crypto.randomUUID(),
      panelId,
      ...input,
      name,
      staffRoleIds: [...new Set(input.staffRoleIds)],
      form: input.form.map((question) => ({ ...question })),
    };
    await this.store.saveType(type, target);
    return cloneType(type);
  }

  async open(target: TicketTarget, input: OpenTicketInput): Promise<Ticket> {
    await this.requirePanel(target, input.panelId);
    const type = await this.requireType(target, input.typeId);
    if (type.panelId !== input.panelId) {
      throw new Error("The ticket type does not belong to this panel.");
    }
    const blacklisted = await this.store.blacklist(target, input.openerId);
    if (blacklisted) {
      throw new Error(
        `You cannot open tickets: ${blacklisted.reason ?? "the server blocked you"}.`,
      );
    }
    const open = await this.store.openTickets(target, input.openerId, type.id);
    if (open.length >= type.openLimit) {
      throw new Error(`You already have ${open.length} open ticket(s) of this type.`);
    }
    const answers = input.answers ?? {};
    this.validateAnswers(type, answers);
    const now = input.now ?? new Date();
    const ticket: Ticket = {
      id: crypto.randomUUID(),
      ...target,
      panelId: input.panelId,
      typeId: type.id,
      sequence: await this.store.nextSequence(target),
      openerId: input.openerId,
      channelId: "",
      state: "open",
      priority: "normal",
      claimedBy: null,
      closeReason: null,
      openedAt: new Date(now),
      lastActivityAt: new Date(now),
      warnedAt: null,
      closedAt: null,
    };
    ticket.channelId = await this.discord.createSpace(target, type, ticket, answers);
    await this.store.saveTicket(ticket);
    await this.discord.announceOpening(target, ticket, type);
    return cloneTicket(ticket);
  }

  async claim(target: TicketTarget, ticketId: string, actorId: string): Promise<Ticket> {
    const { ticket, type } = await this.staffTicket(target, ticketId, actorId);
    this.requireOpen(ticket);
    if (ticket.claimedBy && ticket.claimedBy !== actorId) {
      throw new Error(`This ticket is already claimed by <@${ticket.claimedBy}>.`);
    }
    ticket.claimedBy = actorId;
    ticket.lastActivityAt = new Date();
    ticket.warnedAt = null;
    await this.store.saveTicket(ticket);
    void type;
    return cloneTicket(ticket);
  }

  async unclaim(target: TicketTarget, ticketId: string, actorId: string): Promise<Ticket> {
    const { ticket } = await this.staffTicket(target, ticketId, actorId);
    this.requireOpen(ticket);
    if (ticket.claimedBy !== actorId) {
      throw new Error("You can only release your own claim.");
    }
    ticket.claimedBy = null;
    ticket.lastActivityAt = new Date();
    await this.store.saveTicket(ticket);
    return cloneTicket(ticket);
  }

  async close(
    target: TicketTarget,
    ticketId: string,
    actorId: string,
    reason = "",
  ): Promise<Ticket> {
    const { ticket, type } = await this.requireTicketWithType(target, ticketId);
    this.requireOpen(ticket);
    const isStaff = await this.discord.isStaff(target, actorId, type);
    const config = await this.configuration.read(target);
    if (
      actorId !== "system" &&
      !isStaff &&
      !(config.openerMayClose && actorId === ticket.openerId)
    ) {
      throw new Error("Only ticket staff or the opener may close this ticket.");
    }
    ticket.state = "closed";
    ticket.closeReason = reason.trim().slice(0, 1_000) || null;
    ticket.closedAt = new Date();
    await this.discord.updateAccess(target, ticket, type, false);
    await this.store.saveTicket(ticket);
    if (config.transcripts) {
      const capture = await this.discord.captureTranscript(target, ticket, config.copyAttachments);
      await this.store.addTranscript(
        {
          id: crypto.randomUUID(),
          ticketId: ticket.id,
          openerId: ticket.openerId,
          staffRoleIds: [...type.staffRoleIds],
          document: capture.document,
          objectKey: capture.objectKey,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + config.transcriptRetentionDays * 86_400_000),
        },
        target,
      );
    }
    return cloneTicket(ticket);
  }

  async reopen(target: TicketTarget, ticketId: string, actorId: string): Promise<Ticket> {
    const { ticket, type } = await this.staffTicket(target, ticketId, actorId);
    if (ticket.state !== "closed") {
      throw new Error("Only a closed ticket can be reopened.");
    }
    ticket.state = "open";
    ticket.closedAt = null;
    ticket.closeReason = null;
    ticket.warnedAt = null;
    ticket.lastActivityAt = new Date();
    await this.discord.updateAccess(target, ticket, type, true);
    await this.store.saveTicket(ticket);
    return cloneTicket(ticket);
  }

  async delete(target: TicketTarget, ticketId: string, actorId: string): Promise<Ticket> {
    const pair = await this.requireTicketWithType(target, ticketId);
    if (actorId !== "system" && !(await this.discord.isStaff(target, actorId, pair.type))) {
      throw new Error("Only ticket staff may delete this ticket.");
    }
    const { ticket } = pair;
    if (ticket.state === "deleted") {
      throw new Error("This ticket is already deleted.");
    }
    await this.discord.deleteSpace(target, ticket);
    ticket.state = "deleted";
    ticket.closedAt ??= new Date();
    await this.store.saveTicket(ticket);
    return cloneTicket(ticket);
  }

  async note(
    target: TicketTarget,
    ticketId: string,
    actorId: string,
    bodyInput: string,
  ): Promise<TicketNote> {
    await this.staffTicket(target, ticketId, actorId);
    const body = bodyInput.trim();
    if (body.length === 0 || body.length > 4_000) {
      throw new Error("A staff note must contain 1 to 4,000 characters.");
    }
    const note: TicketNote = {
      id: crypto.randomUUID(),
      ticketId,
      authorId: actorId,
      body,
      createdAt: new Date(),
    };
    await this.store.addNote(note, target);
    return cloneNote(note);
  }

  async blacklist(target: TicketTarget, memberId: string, reason: string | null): Promise<void> {
    await this.store.setBlacklist(
      target,
      {
        memberId,
        reason: reason?.trim().slice(0, 500) || null,
        createdAt: new Date(),
      },
      memberId,
    );
  }

  async unblacklist(target: TicketTarget, memberId: string): Promise<void> {
    await this.store.setBlacklist(target, undefined, memberId);
  }

  async list(target: TicketTarget, state?: TicketState): Promise<readonly Ticket[]> {
    const tickets = await this.store.tickets(target);
    return state ? tickets.filter((ticket) => ticket.state === state) : tickets;
  }

  async processAutoclose(target: TicketTarget, now = new Date()): Promise<number> {
    const config = await this.configuration.read(target);
    if (config.autocloseMinutes === null) {
      return 0;
    }
    let closed = 0;
    for (const ticket of (await this.store.tickets(target)).filter(
      (candidate) => candidate.state === "open",
    )) {
      const inactiveMinutes = (now.getTime() - ticket.lastActivityAt.getTime()) / 60_000;
      if (inactiveMinutes >= config.autocloseMinutes) {
        const actor = ticket.claimedBy ?? "system";
        await this.close(target, ticket.id, actor, "Automatically closed after inactivity.");
        closed += 1;
      } else if (
        !ticket.warnedAt &&
        inactiveMinutes >= Math.max(0, config.autocloseMinutes - config.warningMinutes)
      ) {
        await this.discord.warnAutoclose(target, ticket);
        ticket.warnedAt = new Date(now);
        await this.store.saveTicket(ticket);
      }
    }
    return closed;
  }

  async purgeExpiredTranscripts(target: TicketTarget, now = new Date()): Promise<number> {
    let removed = 0;
    for (const transcript of await this.store.transcripts(target)) {
      if (
        transcript.expiresAt <= now &&
        (await this.store.removeTranscript(target, transcript.id))
      ) {
        removed += 1;
      }
    }
    return removed;
  }

  private validateAnswers(type: TicketType, answers: Readonly<Record<string, string>>): void {
    for (const question of type.form) {
      const answer = answers[question.id] ?? "";
      if (question.required && answer.trim().length === 0) {
        throw new Error(`Answer "${question.label}" is required.`);
      }
      if (answer.length > question.maxLength) {
        throw new Error(`Answer "${question.label}" is too long.`);
      }
    }
  }

  private async requirePanel(target: TicketTarget, id: string): Promise<TicketPanel> {
    const panel = await this.store.panel(target, id);
    if (!panel) {
      throw new Error("That ticket panel does not exist.");
    }
    return panel;
  }

  private async requireType(target: TicketTarget, id: string): Promise<TicketType> {
    const type = await this.store.type(target, id);
    if (!type) {
      throw new Error("That ticket type does not exist.");
    }
    return type;
  }

  private async requireTicketWithType(
    target: TicketTarget,
    ticketId: string,
  ): Promise<{ ticket: Ticket; type: TicketType }> {
    const ticket = await this.store.ticket(target, ticketId);
    if (!ticket) {
      throw new Error("That ticket does not exist.");
    }
    return { ticket, type: await this.requireType(target, ticket.typeId) };
  }

  private async staffTicket(
    target: TicketTarget,
    ticketId: string,
    actorId: string,
  ): Promise<{ ticket: Ticket; type: TicketType }> {
    const pair = await this.requireTicketWithType(target, ticketId);
    if (!(await this.discord.isStaff(target, actorId, pair.type))) {
      throw new Error("Only staff for this ticket type can do that.");
    }
    return pair;
  }

  private requireOpen(ticket: Ticket): void {
    if (ticket.state !== "open") {
      throw new Error("That ticket is not open.");
    }
  }
}

export function registerTicketJobs(coordinator: JobCoordinator, service: TicketService): void {
  coordinator.register("tickets.autoclose", async (job: ScheduledJob) => {
    await service.processAutoclose(parseTarget(job.payload));
  });
  coordinator.register("tickets.transcript-retention", async (job: ScheduledJob) => {
    await service.purgeExpiredTranscripts(parseTarget(job.payload));
  });
}

function validateName(input: string, kind: string): string {
  const value = input.trim();
  if (value.length === 0 || value.length > 64) {
    throw new Error(`A ${kind} name must contain 1 to 64 characters.`);
  }
  return value;
}

function parseTarget(payload: JsonObject): TicketTarget {
  if (typeof payload["botId"] !== "string" || typeof payload["guildId"] !== "string") {
    throw new Error("Ticket job payload is invalid.");
  }
  return { botId: payload["botId"], guildId: payload["guildId"] };
}

function targetKey(target: TicketTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function sameTarget<T extends TicketTarget>(target: TicketTarget): (value: T) => boolean {
  return (value) => value.botId === target.botId && value.guildId === target.guildId;
}

function clonePanel(panel: TicketPanel): TicketPanel {
  return { ...panel, createdAt: new Date(panel.createdAt) };
}

function cloneType(type: TicketType): TicketType {
  return {
    ...type,
    staffRoleIds: [...type.staffRoleIds],
    form: type.form.map((question) => ({ ...question })),
  };
}

function cloneTicket(ticket: Ticket): Ticket {
  return {
    ...ticket,
    openedAt: new Date(ticket.openedAt),
    lastActivityAt: new Date(ticket.lastActivityAt),
    warnedAt: ticket.warnedAt ? new Date(ticket.warnedAt) : null,
    closedAt: ticket.closedAt ? new Date(ticket.closedAt) : null,
  };
}

function cloneNote(note: TicketNote): TicketNote {
  return { ...note, createdAt: new Date(note.createdAt) };
}

function cloneTranscript(transcript: TicketTranscript): TicketTranscript {
  return {
    ...transcript,
    staffRoleIds: [...transcript.staffRoleIds],
    createdAt: new Date(transcript.createdAt),
    expiresAt: new Date(transcript.expiresAt),
  };
}

function cloneBlacklist(entry: TicketBlacklistEntry): TicketBlacklistEntry {
  return { ...entry, createdAt: new Date(entry.createdAt) };
}
