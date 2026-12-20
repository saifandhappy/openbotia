import { createHmac, randomBytes } from "node:crypto";

import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface ConfessionTarget {
  botId: string;
  guildId: string;
}

export interface ConfessionConfiguration {
  channelId: string | null;
  cooldownSeconds: number;
  rejectLinks: boolean;
  voting: { upvote: string; downvote: string } | null;
  anonymousReplies: boolean;
  reviewBeforePosting: boolean;
  authorLogging: boolean;
  reportChannelId: string | null;
}

export const DEFAULT_CONFESSION_CONFIGURATION: ConfessionConfiguration = {
  channelId: null,
  cooldownSeconds: 60,
  rejectLinks: true,
  voting: null,
  anonymousReplies: true,
  reviewBeforePosting: false,
  authorLogging: false,
  reportChannelId: null,
};

export type ConfessionState = "pending" | "posted" | "deleted";

export interface Confession {
  id: string;
  botId: string;
  guildId: string;
  sequence: number;
  category: string | null;
  body: string;
  authorKey: string;
  authorId: string | null;
  state: ConfessionState;
  channelId: string | null;
  messageId: string | null;
  submittedAt: Date;
  postedAt: Date | null;
  deletedAt: Date | null;
  topPostedAt: Date | null;
}

export interface ConfessionMute {
  authorKey: string;
  reason: string | null;
  createdAt: Date;
}

export interface ConfessionStore {
  secret(target: ConfessionTarget): Promise<Uint8Array | undefined>;
  saveSecret(target: ConfessionTarget, secret: Uint8Array): Promise<void>;
  nextSequence(target: ConfessionTarget): Promise<number>;
  confession(target: ConfessionTarget, sequence: number): Promise<Confession | undefined>;
  list(target: ConfessionTarget): Promise<readonly Confession[]>;
  save(confession: Confession): Promise<void>;
  latestForAuthor(target: ConfessionTarget, authorKey: string): Promise<Confession | undefined>;
  mute(target: ConfessionTarget, authorKey: string): Promise<ConfessionMute | undefined>;
  saveMute(target: ConfessionTarget, mute: ConfessionMute): Promise<void>;
  removeMute(target: ConfessionTarget, authorKey: string): Promise<boolean>;
  blacklist(target: ConfessionTarget): Promise<readonly string[]>;
  addBlacklist(target: ConfessionTarget, word: string): Promise<void>;
  removeBlacklist(target: ConfessionTarget, word: string): Promise<boolean>;
}

export interface ConfessionConfigurationAdapter {
  read(target: ConfessionTarget): Promise<ConfessionConfiguration>;
}

export interface ConfessionDiscordAdapter {
  post(
    target: ConfessionTarget,
    confession: Confession,
    configuration: ConfessionConfiguration,
  ): Promise<{ channelId: string; messageId: string }>;
  addVoting(
    target: ConfessionTarget,
    channelId: string,
    messageId: string,
    voting: { upvote: string; downvote: string },
  ): Promise<void>;
  reply(
    target: ConfessionTarget,
    confession: Confession,
    sequence: number,
    body: string,
  ): Promise<void>;
  report(target: ConfessionTarget, confession: Confession, reason: string): Promise<void>;
  delete(target: ConfessionTarget, confession: Confession): Promise<void>;
  voteBalance(target: ConfessionTarget, confession: Confession): Promise<number>;
  postWeeklyTop(target: ConfessionTarget, confession: Confession): Promise<void>;
  isModerator(target: ConfessionTarget, memberId: string): Promise<boolean>;
}

export interface SubmitConfessionInput {
  authorId: string;
  body: string;
  category?: string | null;
  now?: Date;
}

export class MemoryConfessionStore implements ConfessionStore {
  private readonly secrets = new Map<string, Uint8Array>();
  private readonly records = new Map<string, Confession>();
  private readonly sequences = new Map<string, number>();
  private readonly mutes = new Map<string, ConfessionMute>();
  private readonly blacklists = new Map<string, Set<string>>();

  async secret(target: ConfessionTarget): Promise<Uint8Array | undefined> {
    const secret = this.secrets.get(targetKey(target));
    return secret ? new Uint8Array(secret) : undefined;
  }

  async saveSecret(target: ConfessionTarget, secret: Uint8Array): Promise<void> {
    this.secrets.set(targetKey(target), new Uint8Array(secret));
  }

  async nextSequence(target: ConfessionTarget): Promise<number> {
    const key = targetKey(target);
    const next = (this.sequences.get(key) ?? 0) + 1;
    this.sequences.set(key, next);
    return next;
  }

  async confession(target: ConfessionTarget, sequence: number): Promise<Confession | undefined> {
    const record = [...this.records.values()].find(
      (candidate) =>
        candidate.botId === target.botId &&
        candidate.guildId === target.guildId &&
        candidate.sequence === sequence,
    );
    return record ? clone(record) : undefined;
  }

  async list(target: ConfessionTarget): Promise<readonly Confession[]> {
    return [...this.records.values()]
      .filter((record) => record.botId === target.botId && record.guildId === target.guildId)
      .map(clone);
  }

  async save(confession: Confession): Promise<void> {
    this.records.set(confession.id, clone(confession));
  }

  async latestForAuthor(
    target: ConfessionTarget,
    authorKey: string,
  ): Promise<Confession | undefined> {
    const record = [...this.records.values()]
      .filter(
        (candidate) =>
          candidate.botId === target.botId &&
          candidate.guildId === target.guildId &&
          candidate.authorKey === authorKey,
      )
      .sort((left, right) => right.submittedAt.getTime() - left.submittedAt.getTime())[0];
    return record ? clone(record) : undefined;
  }

  async mute(target: ConfessionTarget, authorKey: string): Promise<ConfessionMute | undefined> {
    const mute = this.mutes.get(`${targetKey(target)}:${authorKey}`);
    return mute ? cloneMute(mute) : undefined;
  }

  async saveMute(target: ConfessionTarget, mute: ConfessionMute): Promise<void> {
    this.mutes.set(`${targetKey(target)}:${mute.authorKey}`, cloneMute(mute));
  }

  async removeMute(target: ConfessionTarget, authorKey: string): Promise<boolean> {
    return this.mutes.delete(`${targetKey(target)}:${authorKey}`);
  }

  async blacklist(target: ConfessionTarget): Promise<readonly string[]> {
    return [...(this.blacklists.get(targetKey(target)) ?? [])];
  }

  async addBlacklist(target: ConfessionTarget, word: string): Promise<void> {
    const values = this.blacklists.get(targetKey(target)) ?? new Set<string>();
    values.add(word);
    this.blacklists.set(targetKey(target), values);
  }

  async removeBlacklist(target: ConfessionTarget, word: string): Promise<boolean> {
    return this.blacklists.get(targetKey(target))?.delete(word) ?? false;
  }
}

export class ConfessionService {
  private readonly store: ConfessionStore;
  private readonly configuration: ConfessionConfigurationAdapter;
  private readonly discord: ConfessionDiscordAdapter;

  constructor(
    store: ConfessionStore,
    configuration: ConfessionConfigurationAdapter,
    discord: ConfessionDiscordAdapter,
  ) {
    this.store = store;
    this.configuration = configuration;
    this.discord = discord;
  }

  async submit(target: ConfessionTarget, input: SubmitConfessionInput): Promise<Confession> {
    const configuration = await this.configuration.read(target);
    if (!configuration.channelId) {
      throw new Error("The confession channel is not configured.");
    }
    const body = sanitiseBody(input.body);
    if (body.length === 0 || body.length > 2_000) {
      throw new Error("A confession must contain 1 to 2,000 characters.");
    }
    if (configuration.rejectLinks && /\bhttps?:\/\/|discord\.gg\//iu.test(body)) {
      throw new Error("Links are not allowed in confessions.");
    }
    const lower = body.toLocaleLowerCase();
    if (
      (await this.store.blacklist(target)).some((word) => lower.includes(word.toLocaleLowerCase()))
    ) {
      throw new Error("That confession contains a blocked word.");
    }
    const authorKey = await this.authorKey(target, input.authorId);
    if (await this.store.mute(target, authorKey)) {
      throw new Error("You cannot submit another confession while you are muted.");
    }
    const latest = await this.store.latestForAuthor(target, authorKey);
    const now = input.now ?? new Date();
    if (
      latest &&
      now.getTime() - latest.submittedAt.getTime() < configuration.cooldownSeconds * 1_000
    ) {
      throw new Error(
        `Wait ${Math.ceil(
          (configuration.cooldownSeconds * 1_000 - (now.getTime() - latest.submittedAt.getTime())) /
            1_000,
        )} seconds before confessing again.`,
      );
    }
    const record: Confession = {
      id: crypto.randomUUID(),
      ...target,
      sequence: await this.store.nextSequence(target),
      category: input.category?.trim() || null,
      body,
      authorKey,
      authorId: configuration.authorLogging ? input.authorId : null,
      state: configuration.reviewBeforePosting ? "pending" : "posted",
      channelId: null,
      messageId: null,
      submittedAt: new Date(now),
      postedAt: null,
      deletedAt: null,
      topPostedAt: null,
    };
    if (record.state === "posted") {
      const posted = await this.discord.post(target, record, configuration);
      record.channelId = posted.channelId;
      record.messageId = posted.messageId;
      record.postedAt = new Date(now);
      if (configuration.voting) {
        await this.discord.addVoting(
          target,
          posted.channelId,
          posted.messageId,
          configuration.voting,
        );
      }
    }
    await this.store.save(record);
    return clone(record);
  }

  async approve(
    target: ConfessionTarget,
    sequence: number,
    moderatorId: string,
  ): Promise<Confession> {
    if (!(await this.discord.isModerator(target, moderatorId))) {
      throw new Error("Only confession moderators may approve submissions.");
    }
    const record = await this.require(target, sequence);
    if (record.state !== "pending") {
      throw new Error("That confession is not waiting for review.");
    }
    const configuration = await this.configuration.read(target);
    const posted = await this.discord.post(target, record, configuration);
    record.state = "posted";
    record.channelId = posted.channelId;
    record.messageId = posted.messageId;
    record.postedAt = new Date();
    if (configuration.voting) {
      await this.discord.addVoting(
        target,
        posted.channelId,
        posted.messageId,
        configuration.voting,
      );
    }
    await this.store.save(record);
    return clone(record);
  }

  async reply(target: ConfessionTarget, sequence: number, bodyInput: string): Promise<void> {
    const configuration = await this.configuration.read(target);
    if (!configuration.anonymousReplies) {
      throw new Error("Anonymous replies are disabled.");
    }
    const confession = await this.requirePosted(target, sequence);
    const body = sanitiseBody(bodyInput);
    if (body.length === 0 || body.length > 2_000) {
      throw new Error("A confession reply must contain 1 to 2,000 characters.");
    }
    await this.discord.reply(target, confession, sequence, body);
  }

  async report(target: ConfessionTarget, sequence: number, reasonInput: string): Promise<void> {
    const reason = reasonInput.trim().slice(0, 500);
    await this.discord.report(target, await this.requirePosted(target, sequence), reason);
  }

  async mute(
    target: ConfessionTarget,
    sequence: number,
    moderatorId: string,
    reasonInput = "",
  ): Promise<void> {
    if (!(await this.discord.isModerator(target, moderatorId))) {
      throw new Error("Only confession moderators may mute authors.");
    }
    const confession = await this.require(target, sequence);
    await this.store.saveMute(target, {
      authorKey: confession.authorKey,
      reason: reasonInput.trim().slice(0, 500) || null,
      createdAt: new Date(),
    });
  }

  async unmute(target: ConfessionTarget, sequence: number, moderatorId: string): Promise<boolean> {
    if (!(await this.discord.isModerator(target, moderatorId))) {
      throw new Error("Only confession moderators may unmute authors.");
    }
    return this.store.removeMute(target, (await this.require(target, sequence)).authorKey);
  }

  async remove(
    target: ConfessionTarget,
    sequence: number,
    moderatorId: string,
  ): Promise<Confession> {
    if (!(await this.discord.isModerator(target, moderatorId))) {
      throw new Error("Only confession moderators may delete submissions.");
    }
    const confession = await this.require(target, sequence);
    if (confession.state === "deleted") {
      throw new Error("That confession is already deleted.");
    }
    if (confession.state === "posted") {
      await this.discord.delete(target, confession);
    }
    confession.state = "deleted";
    confession.deletedAt = new Date();
    await this.store.save(confession);
    return clone(confession);
  }

  async addBlacklist(target: ConfessionTarget, wordInput: string): Promise<void> {
    const word = wordInput.trim().toLocaleLowerCase();
    if (word.length === 0 || word.length > 100) {
      throw new Error("A blocked word must contain 1 to 100 characters.");
    }
    await this.store.addBlacklist(target, word);
  }

  async weeklyTop(target: ConfessionTarget, now = new Date()): Promise<Confession | undefined> {
    const start = new Date(now.getTime() - 7 * 86_400_000);
    const candidates = (await this.store.list(target)).filter(
      (record) =>
        record.state === "posted" &&
        record.postedAt &&
        record.postedAt >= start &&
        !record.topPostedAt,
    );
    let top: Confession | undefined;
    let topScore = Number.NEGATIVE_INFINITY;
    for (const confession of candidates) {
      const score = await this.discord.voteBalance(target, confession);
      if (score > topScore) {
        top = confession;
        topScore = score;
      }
    }
    if (!top) {
      return undefined;
    }
    await this.discord.postWeeklyTop(target, top);
    top.topPostedAt = new Date(now);
    await this.store.save(top);
    return clone(top);
  }

  private async require(target: ConfessionTarget, sequence: number): Promise<Confession> {
    const confession = await this.store.confession(target, sequence);
    if (!confession) {
      throw new Error("That confession does not exist.");
    }
    return confession;
  }

  private async requirePosted(target: ConfessionTarget, sequence: number): Promise<Confession> {
    const confession = await this.require(target, sequence);
    if (confession.state !== "posted") {
      throw new Error("That confession is not public.");
    }
    return confession;
  }

  private async authorKey(target: ConfessionTarget, authorId: string): Promise<string> {
    const stored = await this.store.secret(target);
    const ensuredSecret = stored ?? randomBytes(32);
    if (!stored) {
      await this.store.saveSecret(target, ensuredSecret);
    }
    return createHmac("sha256", ensuredSecret)
      .update(`${target.botId}:${target.guildId}:${authorId}`)
      .digest("hex");
  }
}

export function registerConfessionJobs(
  coordinator: JobCoordinator,
  service: ConfessionService,
): void {
  coordinator.register("confessions.weekly-top", async (job: ScheduledJob) => {
    await service.weeklyTop(parseTarget(job.payload));
  });
}

function sanitiseBody(input: string): string {
  return input
    .replace(/@(everyone|here)/giu, "@\u200b$1")
    .replace(/<@!?&?\d{5,20}>/gu, "@member")
    .trim();
}

function parseTarget(payload: JsonObject): ConfessionTarget {
  if (typeof payload["botId"] !== "string" || typeof payload["guildId"] !== "string") {
    throw new Error("Confession job payload is invalid.");
  }
  return { botId: payload["botId"], guildId: payload["guildId"] };
}

function targetKey(target: ConfessionTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function clone(confession: Confession): Confession {
  return {
    ...confession,
    submittedAt: new Date(confession.submittedAt),
    postedAt: confession.postedAt ? new Date(confession.postedAt) : null,
    deletedAt: confession.deletedAt ? new Date(confession.deletedAt) : null,
    topPostedAt: confession.topPostedAt ? new Date(confession.topPostedAt) : null,
  };
}

function cloneMute(mute: ConfessionMute): ConfessionMute {
  return { ...mute, createdAt: new Date(mute.createdAt) };
}
