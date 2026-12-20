export interface SnipeConfiguration {
  readonly enabled: boolean;
  readonly entriesPerChannel: number;
  readonly lifetimeMs: number;
  readonly excludedChannelIds?: readonly string[];
  readonly allowBots?: boolean;
}

export type RemovalReason = "user" | "automod" | "moderator" | "purge" | "bot_cleanup" | "unknown";

export interface SnipeBase {
  readonly guildId: string;
  readonly channelId: string;
  readonly messageId: string;
  readonly authorId: string;
  readonly authorDisplayName: string;
  readonly authorIsBot: boolean;
  readonly channelIsAgeRestricted: boolean;
  readonly capturedAt: number;
}

export interface DeletedMessageEvent extends SnipeBase {
  readonly kind: "deleted";
  readonly removalReason: RemovalReason;
  readonly content: string;
  readonly attachmentNames: readonly string[];
}

export interface EditedMessageEvent extends SnipeBase {
  readonly kind: "edited";
  readonly previousContent: string;
  readonly newContent: string;
  readonly attachmentNames: readonly string[];
}

export interface RemovedReactionEvent extends SnipeBase {
  readonly kind: "reaction";
  readonly emoji: string;
  readonly reactorId: string;
}

export type SnipeEvent = DeletedMessageEvent | EditedMessageEvent | RemovedReactionEvent;

export interface SnipeEntry {
  readonly kind: SnipeEvent["kind"];
  readonly guildId: string;
  readonly channelId: string;
  readonly messageId: string;
  readonly authorId: string;
  readonly authorDisplayName: string;
  readonly capturedAt: number;
  readonly expiresAt: number;
  readonly content?: string;
  readonly newContent?: string;
  readonly attachmentNames?: readonly string[];
  readonly emoji?: string;
  readonly reactorId?: string;
}

export type CaptureDecision =
  | Readonly<{ kind: "stored"; entry: SnipeEntry }>
  | Readonly<{
      kind: "ignored";
      reason:
        | "disabled"
        | "moderated"
        | "optout"
        | "excluded_channel"
        | "bot"
        | "age_restricted"
        | "unknown_removal";
    }>;

export interface ReceiptRequest {
  readonly guildId: string;
  readonly channelId: string;
  readonly index: number;
  readonly viewerCanAccessChannel: boolean;
  readonly viewerIsAllowed: boolean;
}

export type ReceiptResult =
  | Readonly<{ status: "ok"; receipt: Readonly<Record<string, unknown>> }>
  | Readonly<{ status: "not_configured" | "denied" | "not_found" }>;

export class SnipeCache {
  #configuration: SnipeConfiguration;
  readonly #optouts = new Set<string>();
  readonly #channels = new Map<string, SnipeEntry[]>();

  constructor(configuration: SnipeConfiguration, restoredOptouts: readonly string[] = []) {
    this.#configuration = validateConfiguration(configuration);
    for (const memberId of restoredOptouts) this.#optouts.add(memberId);
  }

  setConfiguration(configuration: SnipeConfiguration): void {
    this.#configuration = validateConfiguration(configuration);
    for (const key of [...this.#channels.keys()]) this.trim(key);
  }

  optOut(guildId: string, memberId: string): void {
    this.#optouts.add(optoutKey(guildId, memberId));
    this.eraseUser(guildId, memberId);
  }

  optIn(guildId: string, memberId: string): void {
    this.#optouts.delete(optoutKey(guildId, memberId));
  }

  isOptedOut(guildId: string, memberId: string): boolean {
    return this.#optouts.has(optoutKey(guildId, memberId));
  }

  capture(event: SnipeEvent): CaptureDecision {
    if (!this.#configuration.enabled) return { kind: "ignored", reason: "disabled" };
    if (this.#configuration.excludedChannelIds?.includes(event.channelId)) {
      return { kind: "ignored", reason: "excluded_channel" };
    }
    if (event.channelIsAgeRestricted) return { kind: "ignored", reason: "age_restricted" };
    if (event.authorIsBot && !this.#configuration.allowBots) {
      return { kind: "ignored", reason: "bot" };
    }
    if (this.isOptedOut(event.guildId, event.authorId)) {
      return { kind: "ignored", reason: "optout" };
    }
    if (event.kind === "deleted" && event.removalReason !== "user") {
      return {
        kind: "ignored",
        reason: event.removalReason === "unknown" ? "unknown_removal" : "moderated",
      };
    }

    const expiresAt = event.capturedAt + this.#configuration.lifetimeMs;
    const entry: SnipeEntry = {
      kind: event.kind,
      guildId: event.guildId,
      channelId: event.channelId,
      messageId: event.messageId,
      authorId: event.authorId,
      authorDisplayName: event.authorDisplayName,
      capturedAt: event.capturedAt,
      expiresAt,
      ...(event.kind === "deleted"
        ? {
            content: maskSensitiveContent(event.content),
            attachmentNames: event.attachmentNames.map(limitFileName),
          }
        : event.kind === "edited"
          ? {
              content: maskSensitiveContent(event.previousContent),
              newContent: maskSensitiveContent(event.newContent),
              attachmentNames: event.attachmentNames.map(limitFileName),
            }
          : { emoji: event.emoji, reactorId: event.reactorId }),
    };
    const key = channelKey(event.guildId, event.channelId, event.kind);
    const entries = this.#channels.get(key) ?? [];
    entries.push(entry);
    this.#channels.set(key, entries);
    this.trim(key);
    return { kind: "stored", entry: structuredClone(entry) };
  }

  view(
    guildId: string,
    channelId: string,
    kind: SnipeEntry["kind"],
    index: number,
    now: number,
  ): SnipeEntry | undefined {
    if (!Number.isInteger(index) || index < 1) throw new Error("Snipe index must be positive.");
    const key = channelKey(guildId, channelId, kind);
    this.expire(key, now);
    const entry = [...(this.#channels.get(key) ?? [])].reverse()[index - 1];
    return entry === undefined ? undefined : renderSafeEntry(entry);
  }

  receipt(
    request: ReceiptRequest,
    now: number,
    renderer?: (entry: SnipeEntry) => Readonly<Record<string, unknown>>,
  ): ReceiptResult {
    if (!request.viewerCanAccessChannel || !request.viewerIsAllowed) return { status: "denied" };
    const entry = this.view(request.guildId, request.channelId, "deleted", request.index, now);
    if (!entry) return { status: "not_found" };
    if (!renderer) return { status: "not_configured" };
    return { status: "ok", receipt: renderer(entry) };
  }

  clear(guildId: string, channelId?: string): number {
    let removed = 0;
    for (const key of [...this.#channels.keys()]) {
      if (
        key.startsWith(`${guildId}\0`) &&
        (channelId === undefined || key.startsWith(`${guildId}\0${channelId}\0`))
      ) {
        removed += this.#channels.get(key)?.length ?? 0;
        this.#channels.delete(key);
      }
    }
    return removed;
  }

  eraseUser(guildId: string, memberId: string): number {
    let removed = 0;
    for (const [key, entries] of this.#channels) {
      if (!key.startsWith(`${guildId}\0`)) continue;
      const retained = entries.filter((entry) => entry.authorId !== memberId);
      removed += entries.length - retained.length;
      this.#channels.set(key, retained);
    }
    return removed;
  }

  purgeExpired(now: number): number {
    let removed = 0;
    for (const key of this.#channels.keys()) removed += this.expire(key, now);
    return removed;
  }

  count(): number {
    return [...this.#channels.values()].reduce((sum, entries) => sum + entries.length, 0);
  }

  private expire(key: string, now: number): number {
    const entries = this.#channels.get(key) ?? [];
    const retained = entries.filter((entry) => entry.expiresAt > now);
    const removed = entries.length - retained.length;
    if (retained.length === 0) this.#channels.delete(key);
    else this.#channels.set(key, retained);
    return removed;
  }

  private trim(key: string): void {
    const entries = this.#channels.get(key);
    if (!entries) return;
    const retained = entries.slice(-this.#configuration.entriesPerChannel);
    this.#channels.set(key, retained);
  }
}

export function maskSensitiveContent(content: string): string {
  const patterns = [
    /[A-Za-z0-9_-]{23,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}/gu,
    /\b(?:ghp|github_pat|glpat|xox[baprs])_[A-Za-z0-9_-]{12,}\b/giu,
    /\b(?:sk|rk)_[A-Za-z0-9]{16,}\b/gu,
    /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}\b/gu,
  ];
  let masked = content;
  for (const pattern of patterns) masked = masked.replace(pattern, "[sensitive text masked]");
  return masked
    .replace(/@(everyone|here)/giu, "@\u200B$1")
    .replace(/<@!?(\d+)>/gu, "<@\u200B$1>")
    .replace(/<@&(\d+)>/gu, "<@\u200B&$1>");
}

function renderSafeEntry(entry: SnipeEntry): SnipeEntry {
  return {
    ...structuredClone(entry),
    ...(entry.content !== undefined ? { content: maskSensitiveContent(entry.content) } : {}),
    ...(entry.newContent !== undefined
      ? { newContent: maskSensitiveContent(entry.newContent) }
      : {}),
  };
}

function validateConfiguration(configuration: SnipeConfiguration): SnipeConfiguration {
  if (
    !Number.isInteger(configuration.entriesPerChannel) ||
    configuration.entriesPerChannel < 1 ||
    configuration.entriesPerChannel > 50
  ) {
    throw new Error("Snipe entry limit must be from 1 to 50.");
  }
  if (
    !Number.isInteger(configuration.lifetimeMs) ||
    configuration.lifetimeMs < 1_000 ||
    configuration.lifetimeMs > 86_400_000
  ) {
    throw new Error("Snipe lifetime must be from 1 second to 1 day.");
  }
  return structuredClone(configuration);
}

function channelKey(guildId: string, channelId: string, kind: SnipeEntry["kind"]): string {
  return `${guildId}\0${channelId}\0${kind}`;
}

function optoutKey(guildId: string, memberId: string): string {
  return `${guildId}\0${memberId}`;
}

function limitFileName(name: string): string {
  return [...name]
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 32 && codePoint !== 127;
    })
    .join("")
    .slice(0, 255);
}
