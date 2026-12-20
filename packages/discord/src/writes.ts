import { randomUUID } from "node:crypto";

import { DiscordAPIError } from "discord.js";
import type {
  Message,
  MessageCreateOptions,
  MessageEditOptions,
  Snowflake,
  WebhookMessageCreateOptions,
  WebhookMessageEditOptions,
  Webhook,
} from "discord.js";

export interface SendTarget<T = Message> {
  send(payload: MessageCreateOptions): Promise<T>;
}

export interface EditTarget<T = Message> {
  edit(payload: MessageEditOptions): Promise<T>;
}

export interface DeleteTarget {
  delete(): Promise<unknown>;
}

export interface DiscordWriteOptions {
  retries?: number;
  retryDelayMs?: (attempt: number) => number;
}

export interface ManagedWebhook {
  readonly shortId: string;
  readonly id: Snowflake;
  readonly channelId: Snowflake;
  readonly purpose: string;
}

export interface ManagedWebhookClient extends ManagedWebhook {
  send(payload: WebhookMessageCreateOptions): Promise<Message>;
  editMessage(messageId: Snowflake, payload: WebhookMessageEditOptions): Promise<Message>;
  deleteMessage(messageId: Snowflake): Promise<void>;
}

export interface WebhookProvider {
  find(channelId: Snowflake, purpose: string): Promise<ManagedWebhookClient | undefined>;
  create(channelId: Snowflake, purpose: string, name: string): Promise<ManagedWebhookClient>;
}

export interface WebhookPolicy {
  name?: string;
  protectedNames?: readonly string[];
  reason?: string;
}

export async function safeDiscordWrite<T>(
  operation: () => Promise<T>,
  options: DiscordWriteOptions = {},
): Promise<T> {
  const retries = options.retries ?? 2;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const delay = retryableDelay(error);
      if (delay === undefined || attempt >= retries) {
        throw error;
      }
      await sleep(options.retryDelayMs?.(attempt + 1) ?? Math.min(30_000, delay));
    }
  }
  throw lastError;
}

export function safeMessagePayload<T extends MessageCreateOptions | MessageEditOptions>(
  payload: T,
): T {
  if (
    "content" in payload &&
    typeof payload.content === "string" &&
    payload.content.length > 2_000
  ) {
    throw new Error("Discord message content may not exceed 2,000 characters.");
  }
  return {
    ...payload,
    allowedMentions: {
      ...payload.allowedMentions,
      parse: sanitizeMentionParse(payload.allowedMentions?.parse),
      repliedUser: false,
    },
  };
}

export async function safeSendMessage<T>(
  target: SendTarget<T>,
  payload: MessageCreateOptions,
  options?: DiscordWriteOptions,
): Promise<T> {
  return safeDiscordWrite(() => target.send(safeMessagePayload(payload)), options);
}

export async function safeEditMessage<T>(
  target: EditTarget<T>,
  payload: MessageEditOptions,
  options?: DiscordWriteOptions,
): Promise<T> {
  return safeDiscordWrite(() => target.edit(safeMessagePayload(payload)), options);
}

export async function safeDeleteMessage(
  target: DeleteTarget,
  options?: DiscordWriteOptions,
): Promise<void> {
  await safeDiscordWrite(() => target.delete(), options);
}

export function validateWebhookIdentity(policy: WebhookPolicy): string {
  const name = policy.name?.trim() ?? "";
  if (!name || name.length > 80) {
    throw new Error("A webhook name must contain between 1 and 80 characters.");
  }
  const protectedNames = new Set(
    (policy.protectedNames ?? []).map((candidate) => candidate.trim().toLocaleLowerCase()),
  );
  const normalized = name.toLocaleLowerCase();
  if (protectedNames.has(normalized)) {
    throw new Error(`The webhook name "${name}" is protected.`);
  }
  if (/discord|moderator|administrator|system|support/u.test(normalized)) {
    throw new Error(`The webhook name "${name}" is refused by the protected-name rules.`);
  }
  return name;
}

export async function safeWebhookSend(
  webhook: Pick<Webhook, "send">,
  payload: WebhookMessageCreateOptions,
  options?: DiscordWriteOptions,
): Promise<Message> {
  return safeDiscordWrite(
    () => webhook.send(webhookSafePayload(payload)) as Promise<Message>,
    options,
  ) as Promise<Message>;
}

export async function safeWebhookEdit(
  webhook: ManagedWebhookClient,
  messageId: Snowflake,
  payload: WebhookMessageEditOptions,
  options?: DiscordWriteOptions,
): Promise<Message> {
  return safeDiscordWrite(
    () => webhook.editMessage(messageId, webhookSafePayload(payload)),
    options,
  );
}

export class ManagedWebhookPool {
  private readonly clients = new Map<string, Promise<ManagedWebhookClient>>();
  private readonly provider: WebhookProvider;

  constructor(provider: WebhookProvider) {
    this.provider = provider;
  }

  async get(
    channelId: Snowflake,
    purpose: string,
    policy: WebhookPolicy = {},
  ): Promise<ManagedWebhookClient> {
    const name = validateWebhookIdentity({
      ...policy,
      name: policy.name ?? `OpenBotia ${purpose}`.slice(0, 80),
    });
    const key = `${channelId}:${purpose}`;
    const cached = this.clients.get(key);
    if (cached) {
      return cached;
    }
    const pending = this.loadOrCreate(channelId, purpose, name);
    this.clients.set(key, pending);
    try {
      return await pending;
    } catch (error) {
      this.clients.delete(key);
      throw error;
    }
  }

  invalidate(channelId: Snowflake, purpose: string): void {
    this.clients.delete(`${channelId}:${purpose}`);
  }

  private async loadOrCreate(
    channelId: Snowflake,
    purpose: string,
    name: string,
  ): Promise<ManagedWebhookClient> {
    return (
      (await this.provider.find(channelId, purpose)) ??
      (await this.provider.create(channelId, purpose, name))
    );
  }
}

export function newWebhookShortId(): string {
  return randomUUID().replaceAll("-", "").slice(0, 10);
}

function webhookSafePayload<T extends WebhookMessageCreateOptions | WebhookMessageEditOptions>(
  payload: T,
): T {
  return {
    ...safeMessagePayload(payload as MessageEditOptions),
  } as T;
}

function sanitizeMentionParse(
  parse: readonly ("roles" | "users" | "everyone" | "repliedUser")[] | undefined,
): Array<"roles" | "users"> {
  return (parse ?? []).filter(
    (kind): kind is "roles" | "users" => kind === "roles" || kind === "users",
  );
}

function retryableDelay(error: unknown): number | undefined {
  if (error instanceof DiscordAPIError) {
    if (error.status === 429) {
      const requestBody = error.requestBody as { retry_after?: unknown } | undefined;
      const retryAfter = Number(requestBody?.retry_after);
      return Number.isFinite(retryAfter) ? retryAfter : 1_000;
    }
    return error.status >= 500 ? 500 * 2 : undefined;
  }
  const status = (error as { status?: unknown })?.status;
  if (status === 429) {
    return 1_000;
  }
  return typeof status === "number" && status >= 500 ? 500 : undefined;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
