import type {
  CommandContext,
  CommandReply,
  JobCoordinator,
  JsonObject,
  ScheduledJob,
} from "@openbotia/core";

import { parseAfkCommand, sanitizeAfkReason } from "./state.js";
import type { AfkScope } from "./state.js";

export interface AfkTarget {
  botId: string;
  guildId: string;
}

export interface AfkConfiguration {
  allowed: boolean;
  nicknamePrefix: boolean;
  mentionDeleteSeconds: number;
  mentionsRemembered: number;
  maximumReasonLength: number;
  returnGraceSeconds: number;
}

export const DEFAULT_AFK_CONFIGURATION: AfkConfiguration = {
  allowed: true,
  nicknamePrefix: false,
  mentionDeleteSeconds: 10,
  mentionsRemembered: 25,
  maximumReasonLength: 500,
  returnGraceSeconds: 5,
};

export interface AfkStatusRecord {
  id: string;
  botId: string;
  guildId: string | null;
  memberId: string;
  scope: AfkScope;
  reason: string;
  startedAt: Date;
  returnAt: Date | null;
  dmMentions: boolean;
  originalNickname: string | null;
}

export interface AfkMentionRecord {
  id: string;
  afkStatusId: string;
  actorId: string;
  channelId: string;
  messageId: string;
  jumpUrl: string;
  excerpt: string;
  mentionedAt: Date;
}

export interface AfkStore {
  status(
    target: AfkTarget,
    memberId: string,
    scope: AfkScope,
  ): Promise<AfkStatusRecord | undefined>;
  effective(target: AfkTarget, memberId: string): Promise<AfkStatusRecord | undefined>;
  statuses(target: AfkTarget): Promise<readonly AfkStatusRecord[]>;
  save(status: AfkStatusRecord): Promise<void>;
  remove(statusId: string): Promise<boolean>;
  mentions(statusId: string): Promise<readonly AfkMentionRecord[]>;
  addMention(mention: AfkMentionRecord, maximum: number): Promise<void>;
}

export interface AfkConfigurationAdapter {
  read(target: AfkTarget): Promise<AfkConfiguration>;
}

export interface AfkReasonPolicy {
  validate(target: AfkTarget, memberId: string, reason: string): Promise<string>;
}

export interface AfkDiscordAdapter {
  applyNicknamePrefix(target: AfkTarget, memberId: string): Promise<string | null>;
  restoreNickname(
    target: AfkTarget,
    memberId: string,
    originalNickname: string | null,
  ): Promise<void>;
  sendMentionReply(
    target: AfkTarget,
    channelId: string,
    content: string,
    deleteAfterSeconds: number,
  ): Promise<void>;
  sendMentionDm(target: AfkTarget, memberId: string, content: string): Promise<void>;
  sendReturnSummary(
    target: AfkTarget,
    channelId: string,
    memberId: string,
    content: string,
  ): Promise<void>;
}

export interface AfkSchedulerAdapter {
  schedule(target: AfkTarget, statusId: string, memberId: string, runAt: Date): Promise<void>;
}

export interface AfkMessageInput {
  memberId: string;
  mentionedMemberIds: readonly string[];
  channelId: string;
  messageId: string;
  jumpUrl: string;
  content: string;
  isBot?: boolean;
  isMassMention?: boolean;
  isAfkCommand?: boolean;
  now?: Date;
}

export interface StartAfkInput {
  memberId: string;
  scope?: AfkScope;
  reason: string;
  returnAt?: Date | null;
  dmMentions?: boolean;
  now?: Date;
}

export class MemoryAfkStore implements AfkStore {
  private readonly records = new Map<string, AfkStatusRecord>();
  private readonly mentionRecords = new Map<string, AfkMentionRecord[]>();

  async status(
    target: AfkTarget,
    memberId: string,
    scope: AfkScope,
  ): Promise<AfkStatusRecord | undefined> {
    const record = [...this.records.values()].find(
      (candidate) =>
        candidate.botId === target.botId &&
        (scope === "global" ? candidate.guildId === null : candidate.guildId === target.guildId) &&
        candidate.memberId === memberId &&
        candidate.scope === scope,
    );
    return record ? cloneStatus(record) : undefined;
  }

  async effective(target: AfkTarget, memberId: string): Promise<AfkStatusRecord | undefined> {
    return (
      (await this.status(target, memberId, "server")) ??
      (await this.status(target, memberId, "global"))
    );
  }

  async statuses(target: AfkTarget): Promise<readonly AfkStatusRecord[]> {
    return [...this.records.values()]
      .filter(
        (record) =>
          record.botId === target.botId &&
          (record.guildId === target.guildId || record.scope === "global"),
      )
      .map(cloneStatus);
  }

  async save(status: AfkStatusRecord): Promise<void> {
    this.records.set(status.id, cloneStatus(status));
  }

  async remove(statusId: string): Promise<boolean> {
    const removed = this.records.delete(statusId);
    this.mentionRecords.delete(statusId);
    return removed;
  }

  async mentions(statusId: string): Promise<readonly AfkMentionRecord[]> {
    return (this.mentionRecords.get(statusId) ?? []).map(cloneMention);
  }

  async addMention(mention: AfkMentionRecord, maximum: number): Promise<void> {
    const records = this.mentionRecords.get(mention.afkStatusId) ?? [];
    records.push(cloneMention(mention));
    this.mentionRecords.set(mention.afkStatusId, records.slice(-Math.max(0, maximum)));
  }
}

export class AfkService {
  private readonly store: AfkStore;
  private readonly configuration: AfkConfigurationAdapter;
  private readonly policy: AfkReasonPolicy;
  private readonly discord: AfkDiscordAdapter;
  private readonly scheduler: AfkSchedulerAdapter;
  private readonly notices = new Map<string, Date>();

  constructor(
    store: AfkStore,
    configuration: AfkConfigurationAdapter,
    policy: AfkReasonPolicy,
    discord: AfkDiscordAdapter,
    scheduler: AfkSchedulerAdapter,
  ) {
    this.store = store;
    this.configuration = configuration;
    this.policy = policy;
    this.discord = discord;
    this.scheduler = scheduler;
  }

  async execute(operation: string, context: CommandContext): Promise<CommandReply> {
    if (!context.guildId) {
      throw new Error("AFK is available only in a server.");
    }
    const target = { botId: context.botId, guildId: context.guildId };
    const input = String(context.args["input"] ?? "");
    if (operation === "afk") {
      const parsed = parseAfkCommand(input, Date.now());
      const record = await this.start(target, {
        memberId: context.actorId,
        scope: parsed.scope,
        reason: parsed.reason,
        ...(parsed.returnAt !== undefined ? { returnAt: new Date(parsed.returnAt) } : {}),
      });
      return {
        content: `AFK set: ${record.reason}${
          record.returnAt
            ? ` — returning <t:${Math.floor(record.returnAt.getTime() / 1_000)}:R>`
            : ""
        }.`,
        ephemeral: true,
      };
    }
    if (operation === "afk.off") {
      const removed = await this.end(target, context.actorId, false);
      return {
        content: removed ? "Welcome back. Your AFK state was cleared." : "You are not AFK.",
        ephemeral: true,
      };
    }
    if (operation === "afk.scope") {
      const parsed = parseAfkCommand(`scope ${input}`, Date.now());
      await this.start(target, {
        memberId: context.actorId,
        scope: parsed.scope,
        reason: parsed.reason || "Away",
      });
      return { content: `AFK scope set to ${parsed.scope}.`, ephemeral: true };
    }
    if (operation === "afk.dm") {
      const enabled = ["on", "yes", "true"].includes(input.trim().toLocaleLowerCase());
      await this.setDmMentions(target, context.actorId, enabled);
      return {
        content: `AFK mention DMs are now ${enabled ? "on" : "off"}.`,
        ephemeral: true,
      };
    }
    if (operation === "afk.mentions") {
      const mentions = await this.mentionHistory(target, context.actorId);
      return {
        content:
          mentions
            .map(
              (mention) =>
                `- <@${mention.actorId}> in <#${mention.channelId}>: ${mention.excerpt} (${mention.jumpUrl})`,
            )
            .join("\n") || "No mentions were recorded during this AFK period.",
        ephemeral: true,
      };
    }
    if (operation === "afk.list") {
      const records = await this.list(target);
      return {
        content:
          records.map((record) => `- <@${record.memberId}>: ${record.reason}`).join("\n") ||
          "Nobody is currently AFK.",
        ephemeral: true,
      };
    }
    if (operation === "afk.clear") {
      await this.end(target, input.trim(), false);
      return { content: "The member's AFK state was cleared.", ephemeral: true };
    }
    if (operation === "afk.card") {
      return {
        content: "AFK cards require the separate media integration; basic AFK remains available.",
        ephemeral: true,
      };
    }
    if (operation === "afk.config") {
      const config = await this.configuration.read(target);
      return {
        content: `AFK ${config.allowed ? "is enabled" : "is disabled"}; reasons allow ${
          config.maximumReasonLength
        } characters.`,
        ephemeral: true,
      };
    }
    throw new Error(`Unknown AFK operation "${operation}".`);
  }

  async start(target: AfkTarget, input: StartAfkInput): Promise<AfkStatusRecord> {
    const config = await this.configuration.read(target);
    if (!config.allowed) {
      throw new Error("AFK is disabled in this server.");
    }
    const scope = input.scope ?? "server";
    const now = input.now ?? new Date();
    if (input.returnAt && input.returnAt <= now) {
      throw new Error("The AFK return time must be in the future.");
    }
    const existing = await this.store.status(target, input.memberId, scope);
    if (existing) {
      await this.end(target, input.memberId, false, existing.id);
    }
    const checked = await this.policy.validate(
      target,
      input.memberId,
      input.reason.trim() || "Away",
    );
    const reason = sanitizeAfkReason(checked, config.maximumReasonLength);
    const originalNickname = config.nicknamePrefix
      ? await this.discord.applyNicknamePrefix(target, input.memberId)
      : null;
    const record: AfkStatusRecord = {
      id: crypto.randomUUID(),
      botId: target.botId,
      guildId: scope === "global" ? null : target.guildId,
      memberId: input.memberId,
      scope,
      reason: reason || "Away",
      startedAt: new Date(now),
      returnAt: input.returnAt ? new Date(input.returnAt) : null,
      dmMentions: input.dmMentions === true,
      originalNickname,
    };
    await this.store.save(record);
    if (record.returnAt) {
      await this.scheduler.schedule(target, record.id, record.memberId, record.returnAt);
    }
    return cloneStatus(record);
  }

  async end(
    target: AfkTarget,
    memberId: string,
    announce: boolean,
    statusId?: string,
  ): Promise<AfkStatusRecord | undefined> {
    const record = statusId
      ? (await this.store.statuses(target)).find((candidate) => candidate.id === statusId)
      : await this.store.effective(target, memberId);
    if (!record) {
      return undefined;
    }
    const mentions = await this.store.mentions(record.id);
    await this.store.remove(record.id);
    if (record.scope === "server") {
      await this.discord.restoreNickname(target, record.memberId, record.originalNickname);
    }
    if (announce) {
      await this.discord.sendReturnSummary(
        target,
        "",
        memberId,
        `Welcome back, <@${memberId}>. You were away for ${formatElapsed(
          Date.now() - record.startedAt.getTime(),
        )} and received ${mentions.length} mention${mentions.length === 1 ? "" : "s"}.`,
      );
    }
    return cloneStatus(record);
  }

  async handleMessage(target: AfkTarget, input: AfkMessageInput): Promise<void> {
    if (input.isBot || input.isMassMention) {
      return;
    }
    const config = await this.configuration.read(target);
    const now = input.now ?? new Date();
    const own = await this.store.effective(target, input.memberId);
    if (
      own &&
      !input.isAfkCommand &&
      now.getTime() - own.startedAt.getTime() >= config.returnGraceSeconds * 1_000
    ) {
      await this.end(target, input.memberId, true, own.id);
      return;
    }
    for (const memberId of new Set(input.mentionedMemberIds)) {
      if (memberId === input.memberId) {
        continue;
      }
      const record = await this.store.effective(target, memberId);
      if (!record) {
        continue;
      }
      const noticeKey = `${record.id}:${input.memberId}`;
      const lastNotice = this.notices.get(noticeKey);
      if (lastNotice && now.getTime() - lastNotice.getTime() < 5 * 60_000) {
        continue;
      }
      await this.store.addMention(
        {
          id: crypto.randomUUID(),
          afkStatusId: record.id,
          actorId: input.memberId,
          channelId: input.channelId,
          messageId: input.messageId,
          jumpUrl: input.jumpUrl,
          excerpt: sanitizeAfkReason(input.content, 500).slice(0, 500),
          mentionedAt: new Date(now),
        },
        config.mentionsRemembered,
      );
      const content = `<@${memberId}> is AFK for ${formatElapsed(
        now.getTime() - record.startedAt.getTime(),
      )}: ${record.reason}${
        record.returnAt
          ? ` — expected back <t:${Math.floor(record.returnAt.getTime() / 1_000)}:R>`
          : ""
      }`;
      await this.discord.sendMentionReply(
        target,
        input.channelId,
        content,
        config.mentionDeleteSeconds,
      );
      if (record.dmMentions) {
        await this.discord.sendMentionDm(target, memberId, content);
      }
      this.notices.set(noticeKey, new Date(now));
    }
  }

  async expire(
    target: AfkTarget,
    memberId: string,
    statusId: string,
    now = new Date(),
  ): Promise<boolean> {
    const record = (await this.store.statuses(target)).find(
      (candidate) => candidate.id === statusId && candidate.memberId === memberId,
    );
    if (!record?.returnAt || record.returnAt > now) {
      return false;
    }
    await this.end(target, memberId, true, statusId);
    return true;
  }

  async mentionHistory(target: AfkTarget, memberId: string): Promise<readonly AfkMentionRecord[]> {
    const record = await this.store.effective(target, memberId);
    return record ? this.store.mentions(record.id) : [];
  }

  async list(target: AfkTarget): Promise<readonly AfkStatusRecord[]> {
    return this.store.statuses(target);
  }

  private async setDmMentions(
    target: AfkTarget,
    memberId: string,
    enabled: boolean,
  ): Promise<void> {
    const record = await this.store.effective(target, memberId);
    if (!record) {
      throw new Error("Set an AFK reason before changing mention DMs.");
    }
    record.dmMentions = enabled;
    await this.store.save(record);
  }
}

export function registerAfkJobs(coordinator: JobCoordinator, service: AfkService): void {
  coordinator.register("afk.return", async (job: ScheduledJob) => {
    const parsed = parseJobPayload(job.payload);
    await service.expire(parsed.target, parsed.memberId, parsed.statusId);
  });
}

function parseJobPayload(payload: JsonObject): {
  target: AfkTarget;
  memberId: string;
  statusId: string;
} {
  if (
    typeof payload["botId"] !== "string" ||
    typeof payload["guildId"] !== "string" ||
    typeof payload["memberId"] !== "string" ||
    typeof payload["statusId"] !== "string"
  ) {
    throw new Error("AFK job payload is invalid.");
  }
  return {
    target: { botId: payload["botId"], guildId: payload["guildId"] },
    memberId: payload["memberId"],
    statusId: payload["statusId"],
  };
}

function cloneStatus(record: AfkStatusRecord): AfkStatusRecord {
  return {
    ...record,
    startedAt: new Date(record.startedAt),
    returnAt: record.returnAt ? new Date(record.returnAt) : null,
  };
}

function cloneMention(mention: AfkMentionRecord): AfkMentionRecord {
  return { ...mention, mentionedAt: new Date(mention.mentionedAt) };
}

function formatElapsed(milliseconds: number): string {
  const minutes = Math.max(0, Math.floor(milliseconds / 60_000));
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
