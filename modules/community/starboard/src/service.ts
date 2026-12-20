import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface StarboardTarget {
  botId: string;
  guildId: string;
}

export interface Starboard {
  id: string;
  botId: string;
  guildId: string;
  channelId: string;
  emoji: string;
  threshold: number;
  selfStar: boolean;
  keepBelowThreshold: boolean;
  maximumAgeDays: number;
  allowBotMessages: boolean;
  locked: boolean;
  channelIsNsfw: boolean;
  layoutScript: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StarboardEntry {
  id: string;
  starboardId: string;
  sourceChannelId: string;
  sourceMessageId: string;
  boardMessageId: string;
  authorId: string;
  reactionCount: number;
  postedAt: Date;
  updatedAt: Date;
}

export interface StarboardMessage {
  channelId: string;
  messageId: string;
  authorId: string;
  authorIsBot: boolean;
  createdAt: Date;
  channelIsNsfw: boolean;
  authorRoleIds: readonly string[];
  content: string;
  exists: boolean;
}

export interface StarboardSubject {
  type: "channel" | "role" | "member";
  id: string;
}

export interface StarboardStore {
  boards(target: StarboardTarget): Promise<readonly Starboard[]>;
  board(target: StarboardTarget, id: string): Promise<Starboard | undefined>;
  addBoard(board: Starboard): Promise<void>;
  saveBoard(board: Starboard): Promise<void>;
  removeBoard(target: StarboardTarget, id: string): Promise<boolean>;
  entriesForBoard(target: StarboardTarget, boardId: string): Promise<readonly StarboardEntry[]>;
  entry(
    target: StarboardTarget,
    boardId: string,
    sourceChannelId: string,
    sourceMessageId: string,
  ): Promise<StarboardEntry | undefined>;
  addEntry(target: StarboardTarget, entry: StarboardEntry): Promise<void>;
  saveEntry(target: StarboardTarget, entry: StarboardEntry): Promise<void>;
  removeEntry(target: StarboardTarget, entryId: string): Promise<boolean>;
  ignores(target: StarboardTarget): Promise<readonly StarboardSubject[]>;
  setIgnored(target: StarboardTarget, subject: StarboardSubject, ignored: boolean): Promise<void>;
}

export interface StarboardDiscordAdapter {
  inspectMessage(
    target: StarboardTarget,
    sourceChannelId: string,
    sourceMessageId: string,
  ): Promise<StarboardMessage>;
  reactionCount(
    target: StarboardTarget,
    sourceChannelId: string,
    sourceMessageId: string,
    emoji: string,
    entryMessageId: string | undefined,
    excludeUserId: string | undefined,
  ): Promise<number>;
  channelIsNsfw(target: StarboardTarget, channelId: string): Promise<boolean>;
  post(
    target: StarboardTarget,
    board: Starboard,
    original: StarboardMessage,
    count: number,
  ): Promise<string>;
  edit(
    target: StarboardTarget,
    board: Starboard,
    entry: StarboardEntry,
    count: number,
  ): Promise<void>;
  delete(target: StarboardTarget, board: Starboard, messageId: string): Promise<void>;
}

export interface StarboardLimitAdapter {
  maximumBoards(target: StarboardTarget): Promise<number>;
}

export interface StarboardReactionEvent {
  sourceChannelId: string;
  sourceMessageId: string;
  emoji: string;
}

export interface StarboardDeleteEvent {
  sourceChannelId: string;
  sourceMessageId: string;
}

export class MemoryStarboardStore implements StarboardStore {
  private readonly boardsById = new Map<string, Starboard>();
  private readonly entryRecords = new Map<string, StarboardEntry>();
  private readonly ignoredRecords = new Map<string, Map<string, StarboardSubject>>();

  async boards(target: StarboardTarget): Promise<readonly Starboard[]> {
    return [...this.boardsById.values()]
      .filter((board) => board.botId === target.botId && board.guildId === target.guildId)
      .map(cloneBoard);
  }

  async board(target: StarboardTarget, id: string): Promise<Starboard | undefined> {
    const board = this.boardsById.get(id);
    return board && board.botId === target.botId && board.guildId === target.guildId
      ? cloneBoard(board)
      : undefined;
  }

  async addBoard(board: Starboard): Promise<void> {
    this.boardsById.set(board.id, cloneBoard(board));
  }

  async saveBoard(board: Starboard): Promise<void> {
    this.boardsById.set(board.id, cloneBoard(board));
  }

  async removeBoard(target: StarboardTarget, id: string): Promise<boolean> {
    const board = await this.board(target, id);
    if (!board) {
      return false;
    }
    this.boardsById.delete(id);
    for (const [entryId, entry] of this.entryRecords) {
      if (entry.starboardId === id) {
        this.entryRecords.delete(entryId);
      }
    }
    return true;
  }

  async entriesForBoard(
    target: StarboardTarget,
    boardId: string,
  ): Promise<readonly StarboardEntry[]> {
    if (!(await this.board(target, boardId))) {
      return [];
    }
    return [...this.entryRecords.values()]
      .filter((entry) => entry.starboardId === boardId)
      .map(cloneEntry);
  }

  async entry(
    target: StarboardTarget,
    boardId: string,
    sourceChannelId: string,
    sourceMessageId: string,
  ): Promise<StarboardEntry | undefined> {
    if (!(await this.board(target, boardId))) {
      return undefined;
    }
    const entry = [...this.entryRecords.values()].find(
      (candidate) =>
        candidate.starboardId === boardId &&
        candidate.sourceChannelId === sourceChannelId &&
        candidate.sourceMessageId === sourceMessageId,
    );
    return entry ? cloneEntry(entry) : undefined;
  }

  async addEntry(target: StarboardTarget, entry: StarboardEntry): Promise<void> {
    if (!(await this.board(target, entry.starboardId))) {
      throw new Error("The starboard entry refers to a missing board.");
    }
    this.entryRecords.set(entry.id, cloneEntry(entry));
  }

  async saveEntry(target: StarboardTarget, entry: StarboardEntry): Promise<void> {
    await this.addEntry(target, entry);
  }

  async removeEntry(target: StarboardTarget, entryId: string): Promise<boolean> {
    const entry = this.entryRecords.get(entryId);
    if (!entry || !(await this.board(target, entry.starboardId))) {
      return false;
    }
    return this.entryRecords.delete(entryId);
  }

  async ignores(target: StarboardTarget): Promise<readonly StarboardSubject[]> {
    return [...(this.ignoredRecords.get(targetKey(target))?.values() ?? [])].map((subject) => ({
      ...subject,
    }));
  }

  async setIgnored(
    target: StarboardTarget,
    subject: StarboardSubject,
    ignored: boolean,
  ): Promise<void> {
    const records =
      this.ignoredRecords.get(targetKey(target)) ?? new Map<string, StarboardSubject>();
    const key = `${subject.type}:${subject.id}`;
    if (ignored) {
      records.set(key, { ...subject });
    } else {
      records.delete(key);
    }
    this.ignoredRecords.set(targetKey(target), records);
  }
}

export class StarboardService {
  private readonly store: StarboardStore;
  private readonly discord: StarboardDiscordAdapter;
  private readonly limits: StarboardLimitAdapter;

  constructor(
    store: StarboardStore,
    discord: StarboardDiscordAdapter,
    limits: StarboardLimitAdapter,
  ) {
    this.store = store;
    this.discord = discord;
    this.limits = limits;
  }

  async add(
    target: StarboardTarget,
    channelId: string,
    emoji: string,
    threshold = 3,
  ): Promise<Starboard> {
    validateThreshold(threshold);
    if (emoji.trim().length === 0 || emoji.length > 100) {
      throw new Error("A starboard emoji is required and may not exceed 100 characters.");
    }
    const boards = await this.store.boards(target);
    if (boards.length >= (await this.limits.maximumBoards(target))) {
      throw new Error("This server reached its starboard limit.");
    }
    if (boards.some((board) => board.channelId === channelId && board.emoji === emoji)) {
      throw new Error("That channel and emoji already form a starboard.");
    }
    const board: Starboard = {
      id: crypto.randomUUID(),
      botId: target.botId,
      guildId: target.guildId,
      channelId,
      emoji,
      threshold,
      selfStar: false,
      keepBelowThreshold: false,
      maximumAgeDays: 30,
      allowBotMessages: false,
      locked: false,
      channelIsNsfw: await this.discord.channelIsNsfw(target, channelId),
      layoutScript: "",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await this.store.addBoard(board);
    return cloneBoard(board);
  }

  async list(target: StarboardTarget): Promise<readonly Starboard[]> {
    return this.store.boards(target);
  }

  async remove(target: StarboardTarget, boardId: string): Promise<boolean> {
    const board = await this.store.board(target, boardId);
    if (!board) {
      return false;
    }
    for (const entry of await this.store.entriesForBoard(target, boardId)) {
      await this.discord.delete(target, board, entry.boardMessageId);
    }
    return this.store.removeBoard(target, boardId);
  }

  async setThreshold(
    target: StarboardTarget,
    boardId: string,
    threshold: number,
  ): Promise<Starboard> {
    validateThreshold(threshold);
    const board = await this.requireBoard(target, boardId);
    board.threshold = threshold;
    board.updatedAt = new Date();
    await this.store.saveBoard(board);
    await this.reconcileBoard(target, board);
    return cloneBoard(board);
  }

  async setLocked(target: StarboardTarget, boardId: string, locked: boolean): Promise<Starboard> {
    const board = await this.requireBoard(target, boardId);
    board.locked = locked;
    board.updatedAt = new Date();
    await this.store.saveBoard(board);
    return cloneBoard(board);
  }

  async setIgnored(
    target: StarboardTarget,
    subject: StarboardSubject,
    ignored = true,
  ): Promise<void> {
    await this.store.setIgnored(target, subject, ignored);
  }

  async reconcileReaction(target: StarboardTarget, event: StarboardReactionEvent): Promise<number> {
    let changed = 0;
    for (const board of await this.store.boards(target)) {
      if (board.emoji === event.emoji) {
        changed += await this.reconcileOne(target, board, event);
      }
    }
    return changed;
  }

  async reconcileBoard(target: StarboardTarget, board: Starboard): Promise<number> {
    let changed = 0;
    for (const entry of await this.store.entriesForBoard(target, board.id)) {
      changed += await this.reconcileOne(target, board, {
        sourceChannelId: entry.sourceChannelId,
        sourceMessageId: entry.sourceMessageId,
        emoji: board.emoji,
      });
    }
    return changed;
  }

  async originalDeleted(target: StarboardTarget, event: StarboardDeleteEvent): Promise<number> {
    let removed = 0;
    for (const board of await this.store.boards(target)) {
      const entry = await this.store.entry(
        target,
        board.id,
        event.sourceChannelId,
        event.sourceMessageId,
      );
      if (!entry) {
        continue;
      }
      await this.discord.delete(target, board, entry.boardMessageId);
      await this.store.removeEntry(target, entry.id);
      removed += 1;
    }
    return removed;
  }

  private async reconcileOne(
    target: StarboardTarget,
    board: Starboard,
    event: StarboardReactionEvent,
  ): Promise<number> {
    const existing = await this.store.entry(
      target,
      board.id,
      event.sourceChannelId,
      event.sourceMessageId,
    );
    if (board.locked && !existing) {
      return 0;
    }
    const original = await this.discord.inspectMessage(
      target,
      event.sourceChannelId,
      event.sourceMessageId,
    );
    if (!original.exists) {
      return existing ? await this.deleteEntry(target, board, existing) : 0;
    }
    if (
      (original.authorIsBot && !board.allowBotMessages) ||
      Date.now() - original.createdAt.getTime() > board.maximumAgeDays * 86_400_000 ||
      (original.channelIsNsfw && !board.channelIsNsfw) ||
      (await this.isIgnored(target, original, event.sourceChannelId))
    ) {
      return existing ? await this.deleteEntry(target, board, existing) : 0;
    }
    const count = await this.discord.reactionCount(
      target,
      event.sourceChannelId,
      event.sourceMessageId,
      board.emoji,
      existing?.boardMessageId,
      board.selfStar ? undefined : original.authorId,
    );
    if (count < board.threshold) {
      if (existing && !board.keepBelowThreshold) {
        return this.deleteEntry(target, board, existing);
      }
      return 0;
    }
    if (!existing) {
      const boardMessageId = await this.discord.post(target, board, original, count);
      const now = new Date();
      await this.store.addEntry(target, {
        id: crypto.randomUUID(),
        starboardId: board.id,
        sourceChannelId: event.sourceChannelId,
        sourceMessageId: event.sourceMessageId,
        boardMessageId,
        authorId: original.authorId,
        reactionCount: count,
        postedAt: now,
        updatedAt: now,
      });
      return 1;
    }
    if (count === existing.reactionCount) {
      return 0;
    }
    await this.discord.edit(target, board, existing, count);
    existing.reactionCount = count;
    existing.updatedAt = new Date();
    await this.store.saveEntry(target, existing);
    return 1;
  }

  private async deleteEntry(
    target: StarboardTarget,
    board: Starboard,
    entry: StarboardEntry,
  ): Promise<number> {
    await this.discord.delete(target, board, entry.boardMessageId);
    await this.store.removeEntry(target, entry.id);
    return 1;
  }

  private async isIgnored(
    target: StarboardTarget,
    original: StarboardMessage,
    sourceChannelId: string,
  ): Promise<boolean> {
    return (await this.store.ignores(target)).some(
      (subject) =>
        (subject.type === "channel" && subject.id === sourceChannelId) ||
        (subject.type === "member" && subject.id === original.authorId) ||
        (subject.type === "role" && original.authorRoleIds.includes(subject.id)),
    );
  }

  private async requireBoard(target: StarboardTarget, boardId: string): Promise<Starboard> {
    const board = await this.store.board(target, boardId);
    if (!board) {
      throw new Error("That starboard does not exist.");
    }
    return board;
  }
}

export function registerStarboardJobs(
  coordinator: JobCoordinator,
  service: StarboardService,
): void {
  coordinator.register("starboard.reconcile-entry", async (job: ScheduledJob) => {
    const payload = parseJobPayload(job.payload);
    await service.reconcileReaction(payload.target, payload.event);
  });
}

function validateThreshold(threshold: number): void {
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 1_000) {
    throw new Error("A starboard threshold must be an integer from 1 to 1,000.");
  }
}

function parseJobPayload(payload: JsonObject): {
  target: StarboardTarget;
  event: StarboardReactionEvent;
} {
  const botId = payload["botId"];
  const guildId = payload["guildId"];
  const sourceChannelId = payload["sourceChannelId"];
  const sourceMessageId = payload["sourceMessageId"];
  const emoji = payload["emoji"];
  if (
    typeof botId !== "string" ||
    typeof guildId !== "string" ||
    typeof sourceChannelId !== "string" ||
    typeof sourceMessageId !== "string" ||
    typeof emoji !== "string"
  ) {
    throw new Error("Starboard job payload is invalid.");
  }
  return {
    target: { botId, guildId },
    event: { sourceChannelId, sourceMessageId, emoji },
  };
}

function targetKey(target: StarboardTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function cloneBoard(board: Starboard): Starboard {
  return {
    ...board,
    createdAt: new Date(board.createdAt),
    updatedAt: new Date(board.updatedAt),
  };
}

function cloneEntry(entry: StarboardEntry): StarboardEntry {
  return {
    ...entry,
    postedAt: new Date(entry.postedAt),
    updatedAt: new Date(entry.updatedAt),
  };
}
