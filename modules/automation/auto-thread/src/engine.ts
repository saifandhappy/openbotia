export type AutoThreadFilter = "all" | "media" | "links" | "text";

export interface AutoThreadConfiguration {
  readonly enabled: boolean;
  readonly filter: AutoThreadFilter;
  readonly strict?: boolean;
  readonly threadOnReplies?: boolean;
  readonly nameTemplate?: string;
  readonly autoArchiveMinutes?: 60 | 1_440 | 4_320 | 10_080;
  readonly firstMessageScript?: string;
  readonly slowmodeSeconds?: number;
  readonly ignoredRoleIds?: readonly string[];
  readonly blockedWords?: readonly string[];
}

export interface AutoThreadMessage {
  readonly id: string;
  readonly channelId: string;
  readonly authorId: string;
  readonly authorName: string;
  readonly authorDisplayName?: string;
  readonly authorRoleIds: readonly string[];
  readonly content: string;
  readonly authorIsBot: boolean;
  readonly isSystem: boolean;
  readonly isStickyPost: boolean;
  readonly isReply: boolean;
  readonly hasMedia: boolean;
  readonly hasLink: boolean;
  readonly timestamp: number;
}

export interface ThreadCreationPlan {
  readonly kind: "thread";
  readonly channelId: string;
  readonly starterMessageId: string;
  readonly name: string;
  readonly autoArchiveMinutes: 60 | 1_440 | 4_320 | 10_080;
  readonly slowmodeSeconds: number;
  readonly firstMessageScript?: string;
  readonly stableId: `thread:${string}`;
}

export type AutoThreadDecision =
  | Readonly<{
      kind: "skip";
      reason: "disabled" | "bot" | "system" | "sticky" | "reply" | "role" | "filter";
    }>
  | Readonly<{ kind: "delete"; reason: "strict_filter" }>
  | ThreadCreationPlan;

const ARCHIVE_CHOICES = new Set([60, 1_440, 4_320, 10_080] as const);

export function decideAutoThread(
  configuration: AutoThreadConfiguration,
  message: AutoThreadMessage,
  now = new Date(message.timestamp),
): AutoThreadDecision {
  validateConfiguration(configuration);
  if (!configuration.enabled) return { kind: "skip", reason: "disabled" };
  if (message.authorIsBot) return { kind: "skip", reason: "bot" };
  if (message.isSystem) return { kind: "skip", reason: "system" };
  if (message.isStickyPost) return { kind: "skip", reason: "sticky" };
  if (message.isReply && !configuration.threadOnReplies) return { kind: "skip", reason: "reply" };
  if (message.authorRoleIds.some((role) => configuration.ignoredRoleIds?.includes(role))) {
    return { kind: "skip", reason: "role" };
  }
  if (!matchesFilter(configuration.filter, message)) {
    return configuration.strict
      ? { kind: "delete", reason: "strict_filter" }
      : { kind: "skip", reason: "filter" };
  }

  const fallback = message.content.trim()
    ? previewText(message.content)
    : `${message.authorDisplayName ?? message.authorName} thread`;
  const template = configuration.nameTemplate ?? "{message.preview}";
  const rendered = renderThreadName(
    template,
    {
      user: message.authorName,
      displayName: message.authorDisplayName ?? message.authorName,
      date: now,
      preview: previewText(message.content),
    },
    fallback,
    configuration.blockedWords ?? [],
  );
  return {
    kind: "thread",
    channelId: message.channelId,
    starterMessageId: message.id,
    name: rendered,
    autoArchiveMinutes: configuration.autoArchiveMinutes ?? 1_440,
    slowmodeSeconds: configuration.slowmodeSeconds ?? 0,
    ...(configuration.firstMessageScript !== undefined
      ? { firstMessageScript: configuration.firstMessageScript }
      : {}),
    stableId: `thread:${message.id}`,
  };
}

export class ThreadCreationQueue {
  readonly #queued = new Map<
    string,
    Array<Readonly<{ readyAt: number; sequence: number; plan: ThreadCreationPlan }>>
  >();
  readonly #seen = new Set<string>();
  readonly #channelReadyAt = new Map<string, number>();
  readonly #minimumSpacingMs: number;
  #sequence = 0;

  constructor(minimumSpacingMs = 750, restoredIds: readonly string[] = []) {
    if (
      !Number.isInteger(minimumSpacingMs) ||
      minimumSpacingMs < 250 ||
      minimumSpacingMs > 10_000
    ) {
      throw new Error("Thread queue spacing must be from 250 to 10000 milliseconds.");
    }
    this.#minimumSpacingMs = minimumSpacingMs;
    for (const id of restoredIds) this.#seen.add(id);
  }

  enqueue(plan: ThreadCreationPlan, now: number): number {
    if (this.#seen.has(plan.stableId)) return -1;
    this.#seen.add(plan.stableId);
    const items = this.#queued.get(plan.channelId) ?? [];
    const previousReady = items.at(-1)?.readyAt ?? this.#channelReadyAt.get(plan.channelId) ?? now;
    const readyAt = Math.max(now, previousReady + (items.length > 0 ? this.#minimumSpacingMs : 0));
    items.push({ readyAt, sequence: this.#sequence, plan });
    this.#sequence += 1;
    this.#queued.set(plan.channelId, items);
    return readyAt;
  }

  next(now: number): ThreadCreationPlan | undefined {
    let selected:
      | Readonly<{
          channelId: string;
          item: Readonly<{ readyAt: number; sequence: number; plan: ThreadCreationPlan }>;
        }>
      | undefined;
    for (const [channelId, items] of this.#queued) {
      const item = items[0];
      if (!item || item.readyAt > now || (this.#channelReadyAt.get(channelId) ?? 0) > now) continue;
      if (!selected || item.sequence < selected.item.sequence) selected = { channelId, item };
    }
    if (!selected) return undefined;
    const items = this.#queued.get(selected.channelId);
    items?.shift();
    if (items?.length === 0) this.#queued.delete(selected.channelId);
    this.#channelReadyAt.set(selected.channelId, now + this.#minimumSpacingMs);
    return structuredClone(selected.item.plan);
  }

  pending(): number {
    return [...this.#queued.values()].reduce((total, items) => total + items.length, 0);
  }

  forget(stableId: string): void {
    this.#seen.delete(stableId);
  }
}

export function renderThreadName(
  template: string,
  variables: Readonly<{ user: string; displayName: string; date: Date; preview: string }>,
  fallback: string,
  blockedWords: readonly string[],
): string {
  const rendered = template
    .replaceAll("{user}", variables.user)
    .replaceAll("{user.display_name}", variables.displayName)
    .replaceAll("{date.now}", variables.date.toISOString().slice(0, 10))
    .replaceAll("{message.preview}", variables.preview);
  const cleaned = sanitiseThreadName(rendered);
  if (
    cleaned.length === 0 ||
    blockedWords.some((word) => cleaned.toLocaleLowerCase().includes(word.toLocaleLowerCase()))
  ) {
    const safeFallback = sanitiseThreadName(fallback);
    return safeFallback.length > 0 ? safeFallback.slice(0, 100) : "Discussion";
  }
  return cleaned.slice(0, 100);
}

export function sanitiseThreadName(value: string): string {
  return stripControlCharacters(value)
    .replace(/@(everyone|here)/giu, "@\u200b$1")
    .replace(/<@(?:!|&)?\d+>/gu, "[member]")
    .replace(/https?:\/\/\S+|www\.\S+/giu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function previewText(content: string): string {
  return sanitiseThreadName(content).split(/\s+/u).filter(Boolean).slice(0, 8).join(" ");
}

function matchesFilter(filter: AutoThreadFilter, message: AutoThreadMessage): boolean {
  if (filter === "all") return true;
  if (filter === "media") return message.hasMedia;
  if (filter === "links") return message.hasLink;
  return message.content.trim().length > 0 && !message.hasMedia && !message.hasLink;
}

function validateConfiguration(configuration: AutoThreadConfiguration): void {
  if (!["all", "media", "links", "text"].includes(configuration.filter)) {
    throw new Error("Unknown auto-thread filter.");
  }
  if (
    configuration.autoArchiveMinutes !== undefined &&
    !ARCHIVE_CHOICES.has(configuration.autoArchiveMinutes)
  ) {
    throw new Error("Auto-archive duration must be 1h, 24h, 3d, or 7d.");
  }
  if (
    configuration.slowmodeSeconds !== undefined &&
    (!Number.isInteger(configuration.slowmodeSeconds) ||
      configuration.slowmodeSeconds < 0 ||
      configuration.slowmodeSeconds > 21_600)
  ) {
    throw new Error("Thread slowmode must be from 0 to 21600 seconds.");
  }
  if (configuration.nameTemplate !== undefined && configuration.nameTemplate.length > 500) {
    throw new Error("Thread name templates may contain at most 500 characters.");
  }
  if (
    configuration.firstMessageScript !== undefined &&
    (configuration.firstMessageScript.length === 0 ||
      configuration.firstMessageScript.length > 12_000)
  ) {
    throw new Error("Thread first-message scripts may contain 1 to 12000 characters.");
  }
}

function stripControlCharacters(value: string): string {
  return [...value]
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 32 || codePoint === 127 ? " " : character;
    })
    .join("");
}
