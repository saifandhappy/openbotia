import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { validateScript } from "@openbotia/scripting";

export interface EncryptedWebhookToken {
  readonly ciphertext: string;
  readonly iv: string;
  readonly tag: string;
  readonly keyId: string;
}

export interface EncryptionKey {
  readonly id: string;
  readonly bytes: Uint8Array;
}

export interface ManagedWebhookRecord {
  readonly shortId: string;
  readonly discordId: string;
  readonly channelId: string;
  readonly guildId: string;
  readonly defaultName: string;
  readonly encryptedToken: EncryptedWebhookToken;
  readonly creatorId: string;
  readonly state: "active" | "missing" | "deleting" | "deleted";
  readonly lockRoleId?: string;
  readonly purposeGroup?: string;
  readonly defaultAvatarUrl?: string;
}

export interface ManagedWebhookMessageRecord {
  readonly messageId: string;
  readonly webhookShortId: string;
  readonly channelId: string;
  readonly sentBy: string;
}

export interface WebhookCreateInput {
  readonly guildId: string;
  readonly channelId: string;
  readonly name: string;
  readonly creatorId: string;
  readonly avatarUrl?: string;
  readonly lockRoleId?: string;
  readonly purposeGroup?: string;
}

export interface DiscordWebhookApi {
  create(
    input: Readonly<{
      channelId: string;
      name: string;
      avatarUrl?: string;
    }>,
  ): Promise<Readonly<{ id: string; token: string }>>;
  send(
    input: Readonly<{
      webhookId: string;
      token: string;
      channelId: string;
      script: string;
      name?: string;
      avatarUrl?: string;
      threadId?: string;
      allowEveryone: boolean;
      allowRoles: boolean;
    }>,
  ): Promise<Readonly<{ messageId: string }>>;
  edit(
    input: Readonly<{
      webhookId: string;
      token: string;
      messageId: string;
      script: string;
      allowEveryone: boolean;
      allowRoles: boolean;
    }>,
  ): Promise<void>;
  update?(
    input: Readonly<{
      webhookId: string;
      token: string;
      name?: string;
      avatarUrl?: string;
      channelId?: string;
    }>,
  ): Promise<Readonly<{ id: string }>>;
  deleteMessage?(
    input: Readonly<{ webhookId: string; token: string; messageId: string }>,
  ): Promise<void>;
  delete(input: Readonly<{ webhookId: string; token: string }>): Promise<void>;
}

export interface WebhookCaller {
  readonly memberId: string;
  readonly roleIds: readonly string[];
  readonly mayMentionEveryone: boolean;
  readonly mayMentionRoles: boolean;
}

export type WebhookOperationResult<T> =
  | Readonly<{ status: "ok"; value: T }>
  | Readonly<{ status: "unavailable"; reason: "not_configured" | "not_found" | "missing_hook" }>
  | Readonly<{
      status: "denied";
      reason: "protected_name" | "role_locked" | "channel_limit" | "managed_only";
    }>;

const PROTECTED_WEBHOOK_NAMES = new Set(["discord", "clyde", "wumpus", "system"]);

export class ManagedWebhookManager {
  readonly #api: DiscordWebhookApi | undefined;
  readonly #key: EncryptionKey | undefined;
  readonly #records = new Map<string, ManagedWebhookRecord>();
  readonly #messages = new Map<string, ManagedWebhookMessageRecord>();
  readonly #maximumPerGuild: number;
  readonly #protectedNames: readonly string[];

  constructor(
    options: Readonly<{
      api?: DiscordWebhookApi;
      encryptionKey?: EncryptionKey;
      maximumPerGuild?: number;
      protectedNames?: readonly string[];
    }> = {},
  ) {
    this.#api = options.api;
    this.#key = options.encryptionKey;
    this.#maximumPerGuild = options.maximumPerGuild ?? 25;
    this.#protectedNames = options.protectedNames ?? [];
  }

  list(guildId: string): readonly ManagedWebhookRecord[] {
    return [...this.#records.values()]
      .filter((record) => record.guildId === guildId && record.state !== "deleted")
      .map(redactedWebhook);
  }

  get(shortId: string): ManagedWebhookRecord | undefined {
    const record = this.#records.get(shortId);
    return record ? redactedWebhook(record) : undefined;
  }

  async create(input: WebhookCreateInput): Promise<WebhookOperationResult<ManagedWebhookRecord>> {
    const nameError = validateWebhookName(input.name, this.#protectedNames);
    if (nameError === "protected_name") return { status: "denied", reason: nameError };
    if (nameError) throw new Error(nameError);
    if (
      [...this.#records.values()].filter(
        (record) => record.guildId === input.guildId && record.state !== "deleted",
      ).length >= this.#maximumPerGuild
    ) {
      return { status: "denied", reason: "channel_limit" };
    }
    const channelHooks = [...this.#records.values()].filter(
      (record) => record.channelId === input.channelId && record.state !== "deleted",
    );
    if (channelHooks.length >= 15) return { status: "denied", reason: "channel_limit" };
    if (!this.#api || !this.#key) {
      return { status: "unavailable", reason: "not_configured" };
    }
    if (input.purposeGroup !== undefined) {
      const pooled = channelHooks.find((record) => record.purposeGroup === input.purposeGroup);
      if (pooled) return { status: "ok", value: redactedWebhook(pooled) };
    }
    const created = await this.#api.create({
      channelId: input.channelId,
      name: input.name,
      ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
    });
    const record: ManagedWebhookRecord = {
      shortId: randomBytes(6).toString("base64url"),
      discordId: created.id,
      channelId: input.channelId,
      guildId: input.guildId,
      defaultName: input.name.trim(),
      encryptedToken: encryptWebhookToken(created.token, this.#key),
      creatorId: input.creatorId,
      state: "active",
      ...(input.lockRoleId !== undefined ? { lockRoleId: input.lockRoleId } : {}),
      ...(input.purposeGroup !== undefined ? { purposeGroup: input.purposeGroup } : {}),
      ...(input.avatarUrl !== undefined ? { defaultAvatarUrl: input.avatarUrl } : {}),
    };
    this.#records.set(record.shortId, record);
    return { status: "ok", value: redactedWebhook(record) };
  }

  async send(
    shortId: string,
    caller: WebhookCaller,
    input: Readonly<{
      script: string;
      name?: string;
      avatarUrl?: string;
      threadId?: string;
    }>,
  ): Promise<WebhookOperationResult<ManagedWebhookMessageRecord>> {
    let record = this.#records.get(shortId);
    if (!record) return { status: "unavailable", reason: "not_found" };
    if (record.state === "deleted") return { status: "unavailable", reason: "not_found" };
    if (!this.#api || !this.#key) {
      return { status: "unavailable", reason: "not_configured" };
    }
    if (record.state === "missing") {
      const recreated = await this.recreate(record);
      if (!recreated) return { status: "unavailable", reason: "not_configured" };
      record = recreated;
    }
    if (record.state !== "active") return { status: "unavailable", reason: "missing_hook" };
    if (record.lockRoleId && !caller.roleIds.includes(record.lockRoleId)) {
      return { status: "denied", reason: "role_locked" };
    }
    assertSafeScript(input.script);
    if (
      input.name !== undefined &&
      validateWebhookName(input.name, this.#protectedNames) === "protected_name"
    ) {
      return { status: "denied", reason: "protected_name" };
    }
    const sent = await this.#api.send({
      webhookId: record.discordId,
      token: decryptWebhookToken(record.encryptedToken, this.#key),
      channelId: record.channelId,
      script: input.script,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
      ...(input.threadId !== undefined ? { threadId: input.threadId } : {}),
      allowEveryone: caller.mayMentionEveryone,
      allowRoles: caller.mayMentionRoles,
    });
    const message: ManagedWebhookMessageRecord = {
      messageId: sent.messageId,
      webhookShortId: shortId,
      channelId: record.channelId,
      sentBy: caller.memberId,
    };
    this.#messages.set(`${record.channelId}:${sent.messageId}`, message);
    return { status: "ok", value: message };
  }

  async edit(
    channelId: string,
    messageId: string,
    script: string,
    caller: WebhookCaller,
  ): Promise<WebhookOperationResult<void>> {
    const managed = this.#messages.get(`${channelId}:${messageId}`);
    if (!managed) return { status: "denied", reason: "managed_only" };
    const record = this.#records.get(managed.webhookShortId);
    if (!record || record.state !== "active")
      return { status: "unavailable", reason: "missing_hook" };
    if (!this.#api || !this.#key) {
      return { status: "unavailable", reason: "not_configured" };
    }
    if (record.lockRoleId && !caller.roleIds.includes(record.lockRoleId)) {
      return { status: "denied", reason: "role_locked" };
    }
    assertSafeScript(script);
    await this.#api.edit({
      webhookId: record.discordId,
      token: decryptWebhookToken(record.encryptedToken, this.#key),
      messageId,
      script,
      allowEveryone: caller.mayMentionEveryone,
      allowRoles: caller.mayMentionRoles,
    });
    return { status: "ok", value: undefined };
  }

  async remove(
    shortId: string,
  ): Promise<WebhookOperationResult<Readonly<{ deleted: true; shortId: string }>>> {
    const record = this.#records.get(shortId);
    if (!record) return { status: "unavailable", reason: "not_found" };
    if (!this.#api || !this.#key) {
      return { status: "unavailable", reason: "not_configured" };
    }
    await this.#api.delete({
      webhookId: record.discordId,
      token: decryptWebhookToken(record.encryptedToken, this.#key),
    });
    this.#records.set(shortId, { ...record, state: "deleted" });
    for (const [key, message] of this.#messages) {
      if (message.webhookShortId === shortId) this.#messages.delete(key);
    }
    return { status: "ok", value: { deleted: true, shortId } };
  }

  async deleteManagedMessage(
    channelId: string,
    messageId: string,
    caller: WebhookCaller,
  ): Promise<WebhookOperationResult<void>> {
    const managed = this.#messages.get(`${channelId}:${messageId}`);
    if (!managed) return { status: "denied", reason: "managed_only" };
    const record = this.#records.get(managed.webhookShortId);
    if (!record || record.state !== "active") {
      return { status: "unavailable", reason: "missing_hook" };
    }
    if (!this.#api?.deleteMessage || !this.#key) {
      return { status: "unavailable", reason: "not_configured" };
    }
    if (record.lockRoleId && !caller.roleIds.includes(record.lockRoleId)) {
      return { status: "denied", reason: "role_locked" };
    }
    await this.#api.deleteMessage({
      webhookId: record.discordId,
      token: decryptWebhookToken(record.encryptedToken, this.#key),
      messageId,
    });
    this.#messages.delete(`${channelId}:${messageId}`);
    return { status: "ok", value: undefined };
  }

  async rename(
    shortId: string,
    name: string,
  ): Promise<WebhookOperationResult<ManagedWebhookRecord>> {
    const error = validateWebhookName(name, this.#protectedNames);
    if (error === "protected_name") return { status: "denied", reason: error };
    if (error) throw new Error(error);
    return this.updateDiscordRecord(shortId, { name: name.trim() });
  }

  async avatar(
    shortId: string,
    avatarUrl: string,
  ): Promise<WebhookOperationResult<ManagedWebhookRecord>> {
    assertHttpsUrl(avatarUrl, "avatar");
    return this.updateDiscordRecord(shortId, { avatarUrl });
  }

  async move(
    shortId: string,
    channelId: string,
  ): Promise<WebhookOperationResult<ManagedWebhookRecord>> {
    const record = this.#records.get(shortId);
    if (!record) return { status: "unavailable", reason: "not_found" };
    const targetCount = [...this.#records.values()].filter(
      (item) => item.channelId === channelId && item.state !== "deleted",
    ).length;
    if (targetCount >= 15) return { status: "denied", reason: "channel_limit" };
    return this.updateDiscordRecord(shortId, { channelId });
  }

  lock(shortId: string, roleId: string | undefined): WebhookOperationResult<ManagedWebhookRecord> {
    const record = this.#records.get(shortId);
    if (!record) return { status: "unavailable", reason: "not_found" };
    const updated: ManagedWebhookRecord = {
      ...record,
      ...(roleId !== undefined ? { lockRoleId: roleId } : {}),
    };
    if (roleId === undefined) {
      const withoutLock = { ...updated } as {
        [key: string]: unknown;
      };
      delete withoutLock["lockRoleId"];
      const normalized = withoutLock as unknown as ManagedWebhookRecord;
      this.#records.set(shortId, normalized);
      return { status: "ok", value: redactedWebhook(normalized) };
    }
    this.#records.set(shortId, updated);
    return { status: "ok", value: redactedWebhook(updated) };
  }

  markMissing(shortId: string): void {
    const record = this.#records.get(shortId);
    if (record) this.#records.set(shortId, { ...record, state: "missing" });
  }

  restore(record: ManagedWebhookRecord): void {
    const errors = validateWebhookName(record.defaultName, this.#protectedNames);
    if (errors !== undefined) throw new Error(errors);
    if (this.#records.has(record.shortId))
      throw new Error("Webhook short id is already registered.");
    this.#records.set(record.shortId, structuredClone(record));
  }

  private async updateDiscordRecord(
    shortId: string,
    update: Readonly<{ name?: string; avatarUrl?: string; channelId?: string }>,
  ): Promise<WebhookOperationResult<ManagedWebhookRecord>> {
    const record = this.#records.get(shortId);
    if (!record) return { status: "unavailable", reason: "not_found" };
    if (!this.#api?.update || !this.#key) {
      return { status: "unavailable", reason: "not_configured" };
    }
    if (record.state !== "active") return { status: "unavailable", reason: "missing_hook" };
    const result = await this.#api.update({
      webhookId: record.discordId,
      token: decryptWebhookToken(record.encryptedToken, this.#key),
      ...update,
    });
    const updated: ManagedWebhookRecord = {
      ...record,
      discordId: result.id,
      ...(update.name !== undefined ? { defaultName: update.name } : {}),
      ...(update.avatarUrl !== undefined ? { defaultAvatarUrl: update.avatarUrl } : {}),
      ...(update.channelId !== undefined ? { channelId: update.channelId } : {}),
    };
    this.#records.set(shortId, updated);
    return { status: "ok", value: redactedWebhook(updated) };
  }

  private async recreate(record: ManagedWebhookRecord): Promise<ManagedWebhookRecord | undefined> {
    if (!this.#api || !this.#key) return undefined;
    const created = await this.#api.create({
      channelId: record.channelId,
      name: record.defaultName,
      ...(record.defaultAvatarUrl !== undefined ? { avatarUrl: record.defaultAvatarUrl } : {}),
    });
    const recreated: ManagedWebhookRecord = {
      ...record,
      discordId: created.id,
      encryptedToken: encryptWebhookToken(created.token, this.#key),
      state: "active",
    };
    this.#records.set(record.shortId, recreated);
    return recreated;
  }
}

export function encryptWebhookToken(token: string, key: EncryptionKey): EncryptedWebhookToken {
  assertEncryptionKey(key);
  if (token.length === 0 || token.length > 512) throw new Error("Webhook token is invalid.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key.bytes, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64url"),
    iv: iv.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
    keyId: key.id,
  };
}

export function decryptWebhookToken(token: EncryptedWebhookToken, key: EncryptionKey): string {
  assertEncryptionKey(key);
  if (token.keyId !== key.id)
    throw new Error("The configured key cannot decrypt this webhook token.");
  const decipher = createDecipheriv("aes-256-gcm", key.bytes, Buffer.from(token.iv, "base64url"));
  decipher.setAuthTag(Buffer.from(token.tag, "base64url"));
  const clear = Buffer.concat([
    decipher.update(Buffer.from(token.ciphertext, "base64url")),
    decipher.final(),
  ]);
  return clear.toString("utf8");
}

export function redactedWebhook(record: ManagedWebhookRecord): ManagedWebhookRecord {
  const encrypted = {
    ...record.encryptedToken,
    ciphertext: createHash("sha256").update(record.encryptedToken.ciphertext).digest("base64url"),
  };
  return { ...record, encryptedToken: encrypted };
}

export function validateWebhookName(
  name: string,
  protectedNames: readonly string[] = [],
): "protected_name" | string | undefined {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 80)
    return "Webhook names must contain 1 to 80 characters.";
  const normalized = trimmed.toLocaleLowerCase();
  if (
    PROTECTED_WEBHOOK_NAMES.has(normalized) ||
    protectedNames.some((item) => item.trim().toLocaleLowerCase() === normalized) ||
    /(everyone|here)/u.test(normalized)
  ) {
    return "protected_name";
  }
  return undefined;
}

function assertEncryptionKey(key: EncryptionKey): void {
  if (!key.id || key.bytes.length !== 32) {
    throw new Error("Webhook encryption keys must have an id and exactly 32 bytes.");
  }
}

function assertSafeScript(script: string): void {
  const validation = validateScript(script);
  if (!validation.valid) {
    throw new Error(
      `Invalid webhook script: ${validation.issues.map((issue) => issue.message).join("; ")}`,
    );
  }
}

function assertHttpsUrl(value: string, label: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} URL is invalid.`);
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error(`${label} URL must use HTTPS without credentials.`);
  }
}
