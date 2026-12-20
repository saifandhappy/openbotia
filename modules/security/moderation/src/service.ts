import { parseDuration } from "@openbotia/core";

export type ModerationAction =
  | "ban"
  | "softban"
  | "hardban"
  | "unban"
  | "kick"
  | "timeout"
  | "untimeout"
  | "jail"
  | "unjail"
  | "warn"
  | "purge"
  | "lockdown"
  | "unlockdown";

export interface ModerationCase {
  id: string;
  number: number;
  botId: string;
  guildId: string;
  action: ModerationAction;
  targetId: string;
  moderatorId: string;
  reason: string;
  createdAt: Date;
  expiresAt?: Date;
  details?: Readonly<Record<string, unknown>>;
}

export interface CreateCaseInput {
  botId: string;
  guildId: string;
  action: ModerationAction;
  targetId: string;
  moderatorId: string;
  reason: string;
  expiresAt?: Date;
  details?: Readonly<Record<string, unknown>>;
}

export interface ModerationRepository {
  createCase(input: CreateCaseInput): Promise<ModerationCase>;
  listCases(botId: string, guildId: string, targetId?: string): Promise<readonly ModerationCase[]>;
  updateReason(
    botId: string,
    guildId: string,
    caseId: string,
    reason: string,
  ): Promise<ModerationCase | undefined>;
  isHardBanned(botId: string, guildId: string, userId: string): Promise<boolean>;
  setHardBan(botId: string, guildId: string, userId: string, caseId: string): Promise<void>;
  removeHardBan(botId: string, guildId: string, userId: string): Promise<void>;
  saveJailRoles(
    botId: string,
    guildId: string,
    memberId: string,
    roleIds: readonly string[],
  ): Promise<void>;
  takeJailRoles(botId: string, guildId: string, memberId: string): Promise<readonly string[]>;
}

export interface ModerationMessage {
  id: string;
  authorId: string;
  content: string;
  pinned: boolean;
  bot: boolean;
  attachmentCount: number;
  createdAt: Date;
}

export interface PurgeFilter {
  authorId?: string;
  kind?: "bots" | "humans" | "attachments" | "links" | "all";
  includesPinned?: boolean;
}

export interface ModerationGateway {
  ban(guildId: string, userId: string, reason: string, deleteMessageSeconds: number): Promise<void>;
  unban(guildId: string, userId: string, reason: string): Promise<void>;
  kick(guildId: string, memberId: string, reason: string): Promise<void>;
  timeout(
    guildId: string,
    memberId: string,
    durationMs: number | null,
    reason: string,
  ): Promise<void>;
  applyJail(
    guildId: string,
    memberId: string,
    jailedRoleId: string,
    ignoredRoleIds: readonly string[],
  ): Promise<readonly string[]>;
  restoreJail(
    guildId: string,
    memberId: string,
    jailedRoleId: string,
    savedRoleIds: readonly string[],
  ): Promise<void>;
  listMessages(channelId: string, amount: number): Promise<readonly ModerationMessage[]>;
  deleteMessages(channelId: string, messageIds: readonly string[]): Promise<number>;
  setChannelLocked(
    guildId: string,
    channelId: string,
    locked: boolean,
    reason: string,
  ): Promise<void>;
}

export interface ModerationJobScheduler {
  scheduleTemporaryAction(
    id: string,
    runAt: Date,
    action: "unban" | "untimeout" | "unjail",
    input: Readonly<Record<string, string>>,
  ): Promise<void>;
}

export interface ModerationAuthority {
  actorId: string;
  targetId: string;
  ownerId: string;
  botId: string;
  actorRank: number;
  targetRank: number;
  botRank: number;
  isGuildMember: boolean;
}

export interface ModerationServiceOptions {
  repository: ModerationRepository;
  gateway: ModerationGateway;
  scheduler?: ModerationJobScheduler;
  now?: () => Date;
  jailRoleId?: string;
  protectedRoleIds?: readonly string[];
}

const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1_000;
const MAX_PURGE = 1_000;

function assertTarget(
  scope: { moderatorId: string; botId: string },
  targetId: string,
  authority: ModerationAuthority,
) {
  if (
    !targetId ||
    authority.targetId !== targetId ||
    authority.actorId !== scope.moderatorId ||
    authority.botId !== scope.botId
  )
    throw new Error("Moderation authority does not match the requested action.");
  assertCanModerate(authority);
}

export function assertCanModerate(authority: ModerationAuthority): void {
  if (
    !authority.ownerId ||
    !authority.botId ||
    !authority.actorId ||
    !authority.targetId ||
    authority.isGuildMember !== true ||
    ![authority.actorRank, authority.targetRank, authority.botRank].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    throw new Error("Cannot verify member role hierarchy.");
  if (authority.actorId === authority.targetId) {
    throw new Error("A moderator cannot act on themselves.");
  }
  if (authority.targetId === authority.ownerId) {
    throw new Error("The server owner cannot be moderated.");
  }
  if (authority.targetId === authority.botId) {
    throw new Error("The bot cannot moderate itself.");
  }
  if (authority.targetRank >= authority.actorRank) {
    throw new Error("The target is not below the moderator in the role hierarchy.");
  }
  if (authority.targetRank >= authority.botRank) {
    throw new Error("The target is not below the bot in the role hierarchy.");
  }
}

export function validateTimeout(durationMs: number): number {
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0 || durationMs > MAX_TIMEOUT_MS) {
    throw new Error("Timeout duration must be greater than zero and at most 28 days.");
  }
  return durationMs;
}

export function parseModerationDuration(value: string): number {
  const milliseconds = parseDuration(value);
  if (milliseconds > 365 * 24 * 60 * 60 * 1_000) {
    throw new Error("Temporary moderation actions may not exceed one year.");
  }
  return milliseconds;
}

function normalizeReason(reason: string): string {
  const normalized = reason.trim();
  if (normalized.length === 0) {
    throw new Error("A moderation reason is required.");
  }
  if (normalized.length > 512) {
    throw new Error("A moderation reason may not exceed 512 characters.");
  }
  return normalized;
}

export function selectPurgeMessages(
  messages: readonly ModerationMessage[],
  amount: number,
  filter: PurgeFilter = {},
): readonly ModerationMessage[] {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_PURGE) {
    throw new Error(`Purge amount must be between 1 and ${MAX_PURGE}.`);
  }
  return messages
    .filter((message) => filter.includesPinned === true || !message.pinned)
    .filter((message) => !filter.authorId || message.authorId === filter.authorId)
    .filter((message) => {
      switch (filter.kind) {
        case "bots":
          return message.bot;
        case "humans":
          return !message.bot;
        case "attachments":
          return message.attachmentCount > 0;
        case "links":
          return /\bhttps?:\/\/\S+/iu.test(message.content);
        default:
          return true;
      }
    })
    .slice(0, amount);
}

export class ModerationService {
  private readonly repository: ModerationRepository;
  private readonly gateway: ModerationGateway;
  private readonly scheduler: ModerationJobScheduler | undefined;
  private readonly now: () => Date;
  private readonly jailRoleId: string | undefined;
  private readonly protectedRoleIds: readonly string[];

  constructor(options: ModerationServiceOptions) {
    this.repository = options.repository;
    this.gateway = options.gateway;
    this.scheduler = options.scheduler;
    this.now = options.now ?? (() => new Date());
    this.jailRoleId = options.jailRoleId;
    this.protectedRoleIds = options.protectedRoleIds ?? [];
  }

  async ban(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    reason: string,
    authority: ModerationAuthority,
    options: { durationMs?: number; deleteMessageSeconds?: number } = {},
  ): Promise<ModerationCase> {
    assertTarget(scope, targetId, authority);
    const normalizedReason = normalizeReason(reason);
    if (
      options.durationMs !== undefined &&
      (!Number.isSafeInteger(options.durationMs) || options.durationMs <= 0)
    ) {
      throw new Error("Temporary ban duration must be a positive number of milliseconds.");
    }
    const expiresAt =
      options.durationMs !== undefined
        ? new Date(this.now().getTime() + options.durationMs)
        : undefined;
    if (expiresAt) {
      if ((options.durationMs ?? 0) > 365 * 24 * 60 * 60 * 1_000) {
        throw new Error("Temporary bans may not exceed one year.");
      }
      this.requireScheduler("Temporary bans");
    }
    await this.gateway.ban(
      scope.guildId,
      targetId,
      normalizedReason,
      clampDeleteSeconds(options.deleteMessageSeconds ?? 0),
    );
    const record = await this.createCase(scope, "ban", targetId, normalizedReason, expiresAt);
    if (expiresAt) {
      try {
        await this.requireScheduler("Temporary bans").scheduleTemporaryAction(
          this.jobId(record.id, "unban"),
          expiresAt,
          "unban",
          {
            botId: scope.botId,
            guildId: scope.guildId,
            userId: targetId,
            reason: normalizedReason,
          },
        );
      } catch (error) {
        await this.gateway.unban(
          scope.guildId,
          targetId,
          "Rollback because the temporary unban could not be scheduled.",
        );
        throw new Error(
          `The ban was rolled back because its expiry could not be scheduled: ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error },
        );
      }
    }
    return record;
  }

  async softBan(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    reason: string,
    authority: ModerationAuthority,
  ): Promise<ModerationCase> {
    assertTarget(scope, targetId, authority);
    const normalizedReason = normalizeReason(reason);
    await this.gateway.ban(scope.guildId, targetId, normalizedReason, 7 * 24 * 60 * 60);
    const record = await this.createCase(scope, "softban", targetId, normalizedReason);
    try {
      await this.gateway.unban(scope.guildId, targetId, `Soft-ban: ${normalizedReason}`);
    } catch (error) {
      throw new Error(
        `The user was banned, but the automatic unban failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { cause: error },
      );
    }
    return record;
  }

  async hardBan(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    reason: string,
    authority: ModerationAuthority,
    allowed: boolean,
  ): Promise<ModerationCase> {
    if (!allowed) {
      throw new Error("Hard bans require the server owner or an antinuke administrator.");
    }
    assertTarget(scope, targetId, authority);
    const normalizedReason = normalizeReason(reason);
    await this.gateway.ban(scope.guildId, targetId, normalizedReason, 0);
    const record = await this.createCase(scope, "hardban", targetId, normalizedReason);
    await this.repository.setHardBan(scope.botId, scope.guildId, targetId, record.id);
    return record;
  }

  async removeHardBan(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    reason: string,
    allowed: boolean,
  ): Promise<void> {
    if (!allowed) {
      throw new Error("Hard ban removal requires the server owner or an antinuke administrator.");
    }
    const normalizedReason = normalizeReason(reason);
    await this.gateway.unban(scope.guildId, targetId, normalizedReason);
    await this.repository.removeHardBan(scope.botId, scope.guildId, targetId);
    await this.createCase(scope, "unban", targetId, normalizedReason, undefined, {
      hardBanRemoved: true,
    });
  }

  async unban(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    reason: string,
  ): Promise<ModerationCase> {
    if (await this.repository.isHardBanned(scope.botId, scope.guildId, targetId)) {
      throw new Error("This user is hard-banned. Use the dedicated hard-ban removal command.");
    }
    const normalizedReason = normalizeReason(reason);
    await this.gateway.unban(scope.guildId, targetId, normalizedReason);
    return this.createCase(scope, "unban", targetId, normalizedReason);
  }

  async kick(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    reason: string,
    authority: ModerationAuthority,
  ): Promise<ModerationCase> {
    assertTarget(scope, targetId, authority);
    const normalizedReason = normalizeReason(reason);
    await this.gateway.kick(scope.guildId, targetId, normalizedReason);
    return this.createCase(scope, "kick", targetId, normalizedReason);
  }

  async timeout(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    durationMs: number,
    reason: string,
    authority: ModerationAuthority,
  ): Promise<ModerationCase> {
    assertTarget(scope, targetId, authority);
    const normalizedReason = normalizeReason(reason);
    const validated = validateTimeout(durationMs);
    const scheduler = this.requireScheduler("Temporary timeouts");
    await this.gateway.timeout(scope.guildId, targetId, validated, normalizedReason);
    const expiresAt = new Date(this.now().getTime() + validated);
    const record = await this.createCase(scope, "timeout", targetId, normalizedReason, expiresAt);
    try {
      await scheduler.scheduleTemporaryAction(
        this.jobId(record.id, "untimeout"),
        expiresAt,
        "untimeout",
        {
          botId: scope.botId,
          guildId: scope.guildId,
          memberId: targetId,
          reason: normalizedReason,
        },
      );
    } catch (error) {
      await this.gateway.timeout(
        scope.guildId,
        targetId,
        null,
        "Rollback because timeout expiry could not be scheduled.",
      );
      throw new Error(
        `The timeout was rolled back because its expiry could not be scheduled: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { cause: error },
      );
    }
    return record;
  }

  async warn(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    reason: string,
    authority: ModerationAuthority,
  ): Promise<ModerationCase> {
    assertTarget(scope, targetId, authority);
    return this.createCase(scope, "warn", targetId, normalizeReason(reason));
  }

  async jail(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    reason: string,
    authority: ModerationAuthority,
    durationMs?: number,
  ): Promise<ModerationCase> {
    assertTarget(scope, targetId, authority);
    const normalizedReason = normalizeReason(reason);
    const jailRoleId = this.jailRoleId;
    if (!jailRoleId) {
      throw new Error("The jailed role is not configured. Run moderation setup first.");
    }
    if (durationMs !== undefined && (!Number.isSafeInteger(durationMs) || durationMs <= 0)) {
      throw new Error("Jail duration must be a positive number of milliseconds.");
    }
    if (durationMs !== undefined && durationMs > 365 * 24 * 60 * 60 * 1_000) {
      throw new Error("Jail duration may not exceed one year.");
    }
    if (durationMs) this.requireScheduler("Temporary jail");
    const savedRoleIds = await this.gateway.applyJail(
      scope.guildId,
      targetId,
      jailRoleId,
      this.protectedRoleIds,
    );
    await this.repository.saveJailRoles(scope.botId, scope.guildId, targetId, savedRoleIds);
    const expiresAt = durationMs ? new Date(this.now().getTime() + durationMs) : undefined;
    const record = await this.createCase(scope, "jail", targetId, normalizedReason, expiresAt, {
      savedRoleIds,
    });
    if (expiresAt) {
      try {
        await this.requireScheduler("Temporary jail").scheduleTemporaryAction(
          this.jobId(record.id, "unjail"),
          expiresAt,
          "unjail",
          {
            botId: scope.botId,
            guildId: scope.guildId,
            memberId: targetId,
            reason: normalizedReason,
          },
        );
      } catch (error) {
        const rollbackRoles = await this.repository.takeJailRoles(
          scope.botId,
          scope.guildId,
          targetId,
        );
        await this.gateway.restoreJail(scope.guildId, targetId, jailRoleId, rollbackRoles);
        throw new Error(
          `The jail was rolled back because its expiry could not be scheduled: ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error },
        );
      }
    }
    return record;
  }

  async unjail(
    scope: { botId: string; guildId: string; moderatorId: string },
    targetId: string,
    reason: string,
  ): Promise<ModerationCase> {
    const normalizedReason = normalizeReason(reason);
    const jailRoleId = this.jailRoleId;
    if (!jailRoleId) {
      throw new Error("The jailed role is not configured.");
    }
    const savedRoleIds = await this.repository.takeJailRoles(scope.botId, scope.guildId, targetId);
    await this.gateway.restoreJail(scope.guildId, targetId, jailRoleId, savedRoleIds);
    return this.createCase(scope, "unjail", targetId, normalizedReason, undefined, {
      restoredRoleIds: savedRoleIds,
    });
  }

  async purge(
    scope: { botId: string; guildId: string; moderatorId: string },
    channelId: string,
    amount: number,
    filter: PurgeFilter,
  ): Promise<ModerationCase> {
    const fetchLimit = Math.min(MAX_PURGE * 2, Math.max(amount, 100));
    const selected = selectPurgeMessages(
      await this.gateway.listMessages(channelId, fetchLimit),
      amount,
      filter,
    );
    const deleted = await this.gateway.deleteMessages(
      channelId,
      selected.map((message) => message.id),
    );
    return this.createCase(scope, "purge", channelId, `Purged ${deleted} messages.`, undefined, {
      channelId,
      requested: amount,
      deleted,
    });
  }

  async lockdown(
    scope: { botId: string; guildId: string; moderatorId: string },
    channelId: string,
    locked: boolean,
    reason: string,
  ): Promise<ModerationCase> {
    const normalizedReason = normalizeReason(reason);
    await this.gateway.setChannelLocked(scope.guildId, channelId, locked, normalizedReason);
    return this.createCase(
      scope,
      locked ? "lockdown" : "unlockdown",
      channelId,
      normalizedReason,
      undefined,
      { channelId },
    );
  }

  async cases(
    botId: string,
    guildId: string,
    targetId?: string,
  ): Promise<readonly ModerationCase[]> {
    return this.repository.listCases(botId, guildId, targetId);
  }

  async changeReason(
    botId: string,
    guildId: string,
    caseId: string,
    reason: string,
  ): Promise<ModerationCase> {
    const record = await this.repository.updateReason(
      botId,
      guildId,
      caseId,
      normalizeReason(reason),
    );
    if (!record) {
      throw new Error(`Moderation case "${caseId}" was not found.`);
    }
    return record;
  }

  async onBanRemoved(
    scope: { botId: string; guildId: string; moderatorId: string },
    userId: string,
  ): Promise<void> {
    if (!(await this.repository.isHardBanned(scope.botId, scope.guildId, userId))) {
      return;
    }
    await this.gateway.ban(scope.guildId, userId, "Restoring a hard ban after its removal.", 0);
    await this.createCase(scope, "hardban", userId, "Hard ban re-applied after removal.");
  }

  private async createCase(
    scope: { botId: string; guildId: string; moderatorId: string },
    action: ModerationAction,
    targetId: string,
    reason: string,
    expiresAt?: Date,
    details?: Readonly<Record<string, unknown>>,
  ): Promise<ModerationCase> {
    const normalizedReason = normalizeReason(reason);
    return this.repository.createCase({
      botId: scope.botId,
      guildId: scope.guildId,
      action,
      targetId,
      moderatorId: scope.moderatorId,
      reason: normalizedReason,
      ...(expiresAt ? { expiresAt } : {}),
      ...(details ? { details } : {}),
    });
  }

  private requireScheduler(feature: string): ModerationJobScheduler {
    if (!this.scheduler) {
      throw new Error(
        `${feature} is unavailable because no persistent job scheduler is configured.`,
      );
    }
    return this.scheduler;
  }

  private jobId(caseId: string, action: string): string {
    return `moderation:${action}:${caseId}`;
  }
}

function clampDeleteSeconds(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error("Message deletion window may not be negative.");
  }
  return Math.min(7 * 24 * 60 * 60, Math.trunc(value));
}

export class MemoryModerationRepository implements ModerationRepository {
  private readonly cases: ModerationCase[] = [];
  private readonly hardBans = new Map<string, string>();
  private readonly jailRoles = new Map<string, readonly string[]>();

  async createCase(input: CreateCaseInput): Promise<ModerationCase> {
    const number =
      this.cases.filter(
        (record) => record.botId === input.botId && record.guildId === input.guildId,
      ).length + 1;
    const record: ModerationCase = {
      ...input,
      id: crypto.randomUUID(),
      number,
      createdAt: new Date(),
    };
    this.cases.push(record);
    return structuredClone(record);
  }

  async listCases(
    botId: string,
    guildId: string,
    targetId?: string,
  ): Promise<readonly ModerationCase[]> {
    return structuredClone(
      this.cases.filter(
        (record) =>
          record.botId === botId &&
          record.guildId === guildId &&
          (!targetId || record.targetId === targetId),
      ),
    );
  }

  async updateReason(
    botId: string,
    guildId: string,
    caseId: string,
    reason: string,
  ): Promise<ModerationCase | undefined> {
    const record = this.cases.find(
      (item) => item.botId === botId && item.guildId === guildId && item.id === caseId,
    );
    if (!record) return undefined;
    record.reason = reason;
    return structuredClone(record);
  }

  async isHardBanned(botId: string, guildId: string, userId: string): Promise<boolean> {
    return this.hardBans.has(`${botId}:${guildId}:${userId}`);
  }

  async setHardBan(botId: string, guildId: string, userId: string, caseId: string): Promise<void> {
    this.hardBans.set(`${botId}:${guildId}:${userId}`, caseId);
  }

  async removeHardBan(botId: string, guildId: string, userId: string): Promise<void> {
    this.hardBans.delete(`${botId}:${guildId}:${userId}`);
  }

  async saveJailRoles(
    botId: string,
    guildId: string,
    memberId: string,
    roleIds: readonly string[],
  ): Promise<void> {
    this.jailRoles.set(`${botId}:${guildId}:${memberId}`, [...roleIds]);
  }

  async takeJailRoles(
    botId: string,
    guildId: string,
    memberId: string,
  ): Promise<readonly string[]> {
    const key = `${botId}:${guildId}:${memberId}`;
    const roles = [...(this.jailRoles.get(key) ?? [])];
    this.jailRoles.delete(key);
    return roles;
  }
}
