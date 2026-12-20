import { AiTenantBoundaryError, assertTenantIdentity } from "@openbotia/ai";
import type { AiTenantIdentity } from "@openbotia/ai";

export type TenantBotState = "starting" | "online" | "suspended" | "deleting";

export interface EncryptedTenantCredential {
  readonly ciphertext: string;
  readonly keyVersion: string;
  readonly fingerprint: string;
}

export interface TenantBot {
  readonly id: string;
  readonly applicationId: string;
  readonly ownerId: string;
  readonly credential: EncryptedTenantCredential;
  readonly allowedGuildIds: readonly string[];
  readonly state: TenantBotState;
  readonly createdAt: string;
  readonly deletionAt?: string;
}

export interface TenantBotView {
  readonly id: string;
  readonly applicationId: string;
  readonly ownerId: string;
  readonly allowedGuildIds: readonly string[];
  readonly state: TenantBotState;
  readonly credentialFingerprint: string;
  readonly createdAt: string;
  readonly deletionAt?: string;
}

export interface TenantBotStore {
  put(bot: TenantBot): Promise<void>;
  get(botId: string): Promise<TenantBot | undefined>;
  listByOwner(ownerId: string): Promise<readonly TenantBot[]>;
  delete(botId: string): Promise<void>;
}

export class MemoryTenantBotStore implements TenantBotStore {
  private readonly bots = new Map<string, TenantBot>();

  async put(bot: TenantBot): Promise<void> {
    this.bots.set(bot.id, structuredClone(bot));
  }

  async get(botId: string): Promise<TenantBot | undefined> {
    const bot = this.bots.get(botId);
    return bot === undefined ? undefined : structuredClone(bot);
  }

  async listByOwner(ownerId: string): Promise<readonly TenantBot[]> {
    return [...this.bots.values()]
      .filter((bot) => bot.ownerId === ownerId)
      .map((bot) => structuredClone(bot));
  }

  async delete(botId: string): Promise<void> {
    this.bots.delete(botId);
  }
}

export class WhiteLabelPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WhiteLabelPolicyError";
  }
}

export function redactTenantBot(bot: TenantBot): TenantBotView {
  return {
    id: bot.id,
    applicationId: bot.applicationId,
    ownerId: bot.ownerId,
    allowedGuildIds: [...bot.allowedGuildIds],
    state: bot.state,
    credentialFingerprint: bot.credential.fingerprint,
    createdAt: bot.createdAt,
    ...(bot.deletionAt === undefined ? {} : { deletionAt: bot.deletionAt }),
  };
}

export interface WhiteLabelServiceOptions {
  readonly enabled?: boolean;
  readonly maxBotsPerOwner?: number;
  readonly maxServersPerBot?: number;
  readonly deletionGraceMs?: number;
  readonly store?: TenantBotStore;
  readonly now?: () => Date;
}

export class WhiteLabelService {
  private readonly enabled: boolean;
  private readonly maxBotsPerOwner: number;
  private readonly maxServersPerBot: number;
  private readonly deletionGraceMs: number;
  private readonly store: TenantBotStore;
  private readonly now: () => Date;

  constructor(options: WhiteLabelServiceOptions = {}) {
    this.enabled = options.enabled ?? false;
    this.maxBotsPerOwner = options.maxBotsPerOwner ?? 3;
    this.maxServersPerBot = options.maxServersPerBot ?? 20;
    this.deletionGraceMs = options.deletionGraceMs ?? 30 * 86_400_000;
    this.store = options.store ?? new MemoryTenantBotStore();
    this.now = options.now ?? (() => new Date());
  }

  async register(
    ownerId: string,
    applicationId: string,
    credential: EncryptedTenantCredential,
    allowedGuildIds: readonly string[],
  ): Promise<TenantBotView> {
    this.requireEnabled();
    if (!/^\d{1,20}$/.test(applicationId)) {
      throw new WhiteLabelPolicyError("The Discord application id is invalid.");
    }
    if (
      credential.ciphertext.length < 16 ||
      credential.keyVersion.length === 0 ||
      credential.fingerprint.length < 8
    ) {
      throw new WhiteLabelPolicyError(
        "A tenant credential must already be encrypted and have a non-secret fingerprint.",
      );
    }
    if (allowedGuildIds.length > this.maxServersPerBot) {
      throw new WhiteLabelPolicyError(
        `A tenant bot may serve at most ${this.maxServersPerBot} servers.`,
      );
    }
    if ((await this.store.listByOwner(ownerId)).length >= this.maxBotsPerOwner) {
      throw new WhiteLabelPolicyError(
        `The owner already has the maximum of ${this.maxBotsPerOwner} tenant bots.`,
      );
    }
    const bot: TenantBot = {
      id: crypto.randomUUID(),
      applicationId,
      ownerId,
      credential: structuredClone(credential),
      allowedGuildIds: [...new Set(allowedGuildIds)],
      state: "starting",
      createdAt: this.now().toISOString(),
    };
    await this.store.put(bot);
    return redactTenantBot(bot);
  }

  async setAllowlist(
    ownerId: string,
    botId: string,
    allowedGuildIds: readonly string[],
  ): Promise<TenantBotView> {
    const bot = await this.forOwner(ownerId, botId);
    if (allowedGuildIds.length > this.maxServersPerBot) {
      throw new WhiteLabelPolicyError(
        `A tenant bot may serve at most ${this.maxServersPerBot} servers.`,
      );
    }
    const updated = { ...bot, allowedGuildIds: [...new Set(allowedGuildIds)] };
    await this.store.put(updated);
    return redactTenantBot(updated);
  }

  async mayServe(botId: string, guildId: string): Promise<boolean> {
    const bot = await this.store.get(botId);
    return (
      bot !== undefined &&
      bot.state !== "suspended" &&
      bot.state !== "deleting" &&
      bot.allowedGuildIds.includes(guildId)
    );
  }

  async assertTenant(tenant: AiTenantIdentity, ownerId: string): Promise<TenantBotView> {
    assertTenantIdentity(tenant);
    const bot = await this.forOwner(ownerId, tenant.botId);
    if (tenant.guildId !== undefined && !bot.allowedGuildIds.includes(tenant.guildId)) {
      throw new AiTenantBoundaryError(tenant, {
        botId: bot.id,
        guildId: tenant.guildId,
        ...(tenant.userId === undefined ? {} : { userId: tenant.userId }),
      });
    }
    return redactTenantBot(bot);
  }

  async suspend(ownerId: string, botId: string): Promise<TenantBotView> {
    const bot = await this.forOwner(ownerId, botId);
    const updated: TenantBot = { ...bot, state: "suspended" };
    await this.store.put(updated);
    return redactTenantBot(updated);
  }

  async remove(ownerId: string, botId: string): Promise<TenantBotView> {
    const bot = await this.forOwner(ownerId, botId);
    const updated: TenantBot = {
      ...bot,
      state: "deleting",
      deletionAt: new Date(this.now().getTime() + this.deletionGraceMs).toISOString(),
    };
    await this.store.put(updated);
    return redactTenantBot(updated);
  }

  async publicView(ownerId: string, botId: string): Promise<TenantBotView> {
    return redactTenantBot(await this.forOwner(ownerId, botId));
  }

  rateLimitBucket(tenant: AiTenantIdentity): string {
    assertTenantIdentity(tenant);
    return `discord:${tenant.botId}:${tenant.guildId ?? "global"}`;
  }

  private async forOwner(ownerId: string, botId: string): Promise<TenantBot> {
    const bot = await this.store.get(botId);
    if (!bot || bot.ownerId !== ownerId) {
      throw new AiTenantBoundaryError({ botId: botId }, { botId: bot?.id ?? botId });
    }
    return bot;
  }

  private requireEnabled(): void {
    if (!this.enabled) {
      throw new WhiteLabelPolicyError("White-label bots are disabled for this installation.");
    }
  }
}
