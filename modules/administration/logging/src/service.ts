export type LogEventGroup =
  | "messages"
  | "members"
  | "moderation"
  | "roles"
  | "channels"
  | "voice"
  | "invites"
  | "server"
  | "expressions"
  | "threads"
  | "integrations"
  | "automod"
  | "protection";

export interface LogSubscription {
  channelId: string;
  events: readonly string[];
  paused: boolean;
}

export interface LogIgnore {
  kind: "channel" | "member" | "role";
  id: string;
}

export interface LoggingConfiguration {
  botId: string;
  guildId: string;
  subscriptions: readonly LogSubscription[];
  ignored: readonly LogIgnore[];
  format: "embed" | "compact";
  reuploadAttachments: boolean;
  logBotMessages: boolean;
  cachePeriodMs: number;
}

export interface LoggingRepository {
  get(botId: string, guildId: string): Promise<LoggingConfiguration | undefined>;
  save(configuration: LoggingConfiguration): Promise<void>;
}

export interface CachedLogMessage {
  id: string;
  guildId: string;
  channelId: string;
  authorId: string;
  content: string;
  attachmentNames: readonly string[];
  createdAt: Date;
  expiresAt: Date;
}

export interface MessageLogCache {
  put(message: CachedLogMessage): Promise<void>;
  get(guildId: string, messageId: string): Promise<CachedLogMessage | undefined>;
  delete(guildId: string, messageId: string): Promise<void>;
}

export interface DiscordLogEvent {
  type: string;
  group: LogEventGroup;
  guildId: string;
  actorId?: string;
  targetId?: string;
  sourceChannelId?: string;
  sourceMemberRoleIds?: readonly string[];
  sourceBot?: boolean;
  summary: string;
  occurredAt: Date;
  jumpUrl?: string;
  message?: {
    id: string;
    authorId: string;
    content: string;
    attachmentNames: readonly string[];
  };
}

export interface LogEntry {
  guildId: string;
  type: string;
  group: LogEventGroup;
  actorId?: string;
  targetId?: string;
  summary: string;
  oldContent?: string;
  contentUnavailable?: boolean;
  jumpUrl?: string;
  occurredAt: Date;
  format: "embed" | "compact";
  attachmentNames: readonly string[];
}

export interface LoggingGateway {
  sendEntries(channelId: string, entries: readonly LogEntry[]): Promise<void>;
  resolveActor?(event: DiscordLogEvent): Promise<string | undefined>;
}

export const LOG_GROUPS: Readonly<Record<LogEventGroup, readonly string[]>> = {
  messages: ["messageDelete", "messageUpdate", "messageDeleteBulk", "messagePinUpdate"],
  members: ["guildMemberAdd", "guildMemberRemove", "guildMemberUpdate"],
  moderation: ["guildBanAdd", "guildBanRemove", "moderationCase"],
  roles: ["roleCreate", "roleDelete", "roleUpdate"],
  channels: ["channelCreate", "channelDelete", "channelUpdate"],
  voice: ["voiceStateUpdate"],
  invites: ["inviteCreate", "inviteDelete"],
  server: ["guildUpdate"],
  expressions: ["emojiCreate", "emojiUpdate", "emojiDelete", "stickerUpdate"],
  threads: ["threadCreate", "threadDelete", "threadUpdate"],
  integrations: ["webhooksUpdate", "integrationCreate", "integrationDelete"],
  automod: ["automodViolation", "autoModerationActionExecution"],
  protection: ["antinukeIncident", "antiraidIncident"],
};

export function defaultLoggingConfiguration(botId: string, guildId: string): LoggingConfiguration {
  return {
    botId,
    guildId,
    subscriptions: [],
    ignored: [],
    format: "embed",
    reuploadAttachments: false,
    logBotMessages: false,
    cachePeriodMs: 24 * 60 * 60 * 1_000,
  };
}

export function subscriptionMatches(
  subscription: LogSubscription,
  event: DiscordLogEvent,
): boolean {
  if (subscription.paused) return false;
  return subscription.events.includes(event.type) || subscription.events.includes(event.group);
}

export function isLoggingIgnored(
  event: DiscordLogEvent,
  configuration: LoggingConfiguration,
): boolean {
  if (event.group !== "messages" && event.group !== "voice") return false;
  return configuration.ignored.some(
    (ignore) =>
      (ignore.kind === "channel" && ignore.id === event.sourceChannelId) ||
      (ignore.kind === "member" && ignore.id === event.actorId) ||
      (ignore.kind === "role" && event.sourceMemberRoleIds?.includes(ignore.id)),
  );
}

export function batchLogEntries(
  entries: readonly LogEntry[],
  maximumBatchSize = 25,
): readonly (readonly LogEntry[])[] {
  if (!Number.isSafeInteger(maximumBatchSize) || maximumBatchSize < 1 || maximumBatchSize > 50) {
    throw new Error("Log batches must contain 1-50 entries.");
  }
  const batches: Array<readonly LogEntry[]> = [];
  for (let index = 0; index < entries.length; index += maximumBatchSize) {
    batches.push(entries.slice(index, index + maximumBatchSize));
  }
  return batches;
}

export class MemoryMessageLogCache implements MessageLogCache {
  private readonly entries = new Map<string, CachedLogMessage>();
  private readonly maximumPerGuild: number;

  constructor(maximumPerGuild = 5_000) {
    this.maximumPerGuild = maximumPerGuild;
  }

  async put(message: CachedLogMessage): Promise<void> {
    this.prune(new Date());
    const prefix = `${message.guildId}:`;
    const current = [...this.entries.keys()].filter((key) => key.startsWith(prefix));
    if (current.length >= this.maximumPerGuild) {
      this.entries.delete(current[0] ?? "");
    }
    this.entries.set(`${message.guildId}:${message.id}`, structuredClone(message));
  }

  async get(guildId: string, messageId: string): Promise<CachedLogMessage | undefined> {
    const key = `${guildId}:${messageId}`;
    const value = this.entries.get(key);
    if (!value || value.expiresAt <= new Date()) {
      this.entries.delete(key);
      return undefined;
    }
    return structuredClone(value);
  }

  async delete(guildId: string, messageId: string): Promise<void> {
    this.entries.delete(`${guildId}:${messageId}`);
  }

  private prune(now: Date): void {
    for (const [key, value] of this.entries) {
      if (value.expiresAt <= now) this.entries.delete(key);
    }
  }
}

export class LoggingService {
  private readonly repository: LoggingRepository;
  private readonly gateway: LoggingGateway;
  private readonly cache: MessageLogCache | undefined;
  private readonly now: () => Date;

  constructor(
    repository: LoggingRepository,
    gateway: LoggingGateway,
    cache?: MessageLogCache,
    now: () => Date = () => new Date(),
  ) {
    this.repository = repository;
    this.gateway = gateway;
    this.cache = cache;
    this.now = now;
  }

  async configuration(botId: string, guildId: string): Promise<LoggingConfiguration> {
    return (
      (await this.repository.get(botId, guildId)) ?? defaultLoggingConfiguration(botId, guildId)
    );
  }

  async save(configuration: LoggingConfiguration): Promise<void> {
    for (const subscription of configuration.subscriptions) {
      if (subscription.events.length === 0) {
        throw new Error(
          `Subscription for <#${subscription.channelId}> must include at least one event.`,
        );
      }
      const valid = new Set([...Object.keys(LOG_GROUPS), ...Object.values(LOG_GROUPS).flat()]);
      for (const event of subscription.events) {
        if (!valid.has(event)) throw new Error(`Unknown log event or group "${event}".`);
      }
    }
    await this.repository.save(configuration);
  }

  async cacheMessage(
    message: {
      id: string;
      guildId: string;
      channelId: string;
      authorId: string;
      content: string;
      attachmentNames: readonly string[];
      createdAt: Date;
    },
    botId: string,
  ): Promise<void> {
    const config = await this.configuration(botId, message.guildId);
    if (
      !config.subscriptions.some(
        (entry) =>
          entry.events.includes("messages") ||
          entry.events.includes("messageDelete") ||
          entry.events.includes("messageUpdate"),
      )
    ) {
      return;
    }
    if (!this.cache) {
      throw new Error("Message logging is configured but no bounded message cache is available.");
    }
    await this.cache.put({
      ...message,
      expiresAt: new Date(this.now().getTime() + config.cachePeriodMs),
    });
  }

  async process(event: DiscordLogEvent, botId: string): Promise<number> {
    const config = await this.configuration(botId, event.guildId);
    const subscriptions = config.subscriptions.filter((entry) => subscriptionMatches(entry, event));
    if (subscriptions.length === 0 || isLoggingIgnored(event, config)) return 0;
    if (
      event.sourceBot &&
      (!config.logBotMessages ||
        subscriptions.some((entry) => entry.channelId === event.sourceChannelId))
    ) {
      return 0;
    }

    let cached: CachedLogMessage | undefined;
    if (event.message && this.cache) {
      cached = await this.cache.get(event.guildId, event.message.id);
      await this.cache.delete(event.guildId, event.message.id);
      if (event.type === "messageUpdate") {
        await this.cache.put({
          id: event.message.id,
          guildId: event.guildId,
          channelId: event.sourceChannelId ?? "",
          authorId: event.message.authorId,
          content: event.message.content,
          attachmentNames: event.message.attachmentNames,
          createdAt: this.now(),
          expiresAt: new Date(this.now().getTime() + config.cachePeriodMs),
        });
      }
    }
    const actorId =
      event.actorId ?? (await this.gateway.resolveActor?.(event).catch(() => undefined));
    const entry: LogEntry = {
      guildId: event.guildId,
      type: event.type,
      group: event.group,
      ...(actorId ? { actorId } : {}),
      ...(event.targetId ? { targetId: event.targetId } : {}),
      summary: event.summary,
      ...(cached ? { oldContent: cached.content } : {}),
      ...(event.message && !cached ? { contentUnavailable: true } : {}),
      ...(event.jumpUrl ? { jumpUrl: event.jumpUrl } : {}),
      occurredAt: event.occurredAt,
      format: config.format,
      attachmentNames: config.reuploadAttachments
        ? (event.message?.attachmentNames ?? [])
        : (event.message?.attachmentNames ?? []),
    };
    const entries = [entry];
    for (const subscription of subscriptions) {
      try {
        for (const batch of batchLogEntries(entries)) {
          await this.gateway.sendEntries(subscription.channelId, batch);
        }
      } catch {
        const paused = config.subscriptions.map((item) =>
          item.channelId === subscription.channelId ? { ...item, paused: true } : item,
        );
        await this.repository.save({ ...config, subscriptions: paused });
        throw new Error(
          `Log channel <#${subscription.channelId}> could not receive entries; the subscription was paused.`,
        );
      }
    }
    return subscriptions.length;
  }

  async subscribe(
    botId: string,
    guildId: string,
    channelId: string,
    events: readonly string[],
  ): Promise<void> {
    if (!events.length) throw new Error("At least one event or group is required.");
    const config = await this.configuration(botId, guildId);
    const selected = new Set(events);
    await this.save({
      ...config,
      subscriptions: [
        ...config.subscriptions.filter((entry) => entry.channelId !== channelId),
        { channelId, events: [...selected], paused: false },
      ],
    });
  }

  async unsubscribe(
    botId: string,
    guildId: string,
    channelId: string,
    events?: readonly string[],
  ): Promise<void> {
    const config = await this.configuration(botId, guildId);
    const subscriptions = events?.length
      ? config.subscriptions
          .map((entry) =>
            entry.channelId === channelId
              ? { ...entry, events: entry.events.filter((event) => !events.includes(event)) }
              : entry,
          )
          .filter((entry) => entry.events.length > 0)
      : config.subscriptions.filter((entry) => entry.channelId !== channelId);
    await this.save({ ...config, subscriptions });
  }
}

export class MemoryLoggingRepository implements LoggingRepository {
  private readonly configurations = new Map<string, LoggingConfiguration>();

  async get(botId: string, guildId: string): Promise<LoggingConfiguration | undefined> {
    const config = this.configurations.get(`${botId}:${guildId}`);
    return config ? structuredClone(config) : undefined;
  }

  async save(configuration: LoggingConfiguration): Promise<void> {
    this.configurations.set(
      `${configuration.botId}:${configuration.guildId}`,
      structuredClone(configuration),
    );
  }
}
