import { assertRoleGrants, type RoleGrantReader } from "@openbotia/core";
import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface LevelTarget {
  botId: string;
  guildId: string;
}

export interface LevelConfiguration {
  enabled: boolean;
  messageMinimum: number;
  messageMaximum: number;
  messageCooldownSeconds: number;
  minimumMessageLength: number;
  voiceXpPerMinute: number;
  voiceSessionCap: number;
  voiceMinimumMinutes: number;
  stackRewards: boolean;
  multiplierCap: number;
}

export const DEFAULT_LEVEL_CONFIGURATION: LevelConfiguration = {
  enabled: true,
  messageMinimum: 15,
  messageMaximum: 25,
  messageCooldownSeconds: 60,
  minimumMessageLength: 3,
  voiceXpPerMinute: 5,
  voiceSessionCap: 100,
  voiceMinimumMinutes: 1,
  stackRewards: true,
  multiplierCap: 5,
};

export interface MemberXp {
  botId: string;
  guildId: string;
  memberId: string;
  textXp: number;
  voiceXp: number;
  lastMessageAt: Date | null;
  updatedAt: Date;
}

export interface LevelReward {
  level: number;
  roleId: string;
}

export type LevelSubjectType = "channel" | "member" | "role";

export interface LevelSubject {
  type: LevelSubjectType;
  id: string;
}

export interface LevelModifier {
  type: "channel" | "role";
  id: string;
  factor: number;
}

export interface LevelStore {
  getMember(target: LevelTarget, memberId: string): Promise<MemberXp | undefined>;
  saveMembers(members: readonly MemberXp[]): Promise<void>;
  listMembers(
    target: LevelTarget,
    order: "total" | "text" | "voice",
    limit: number,
  ): Promise<readonly MemberXp[]>;
  rewards(target: LevelTarget): Promise<readonly LevelReward[]>;
  addReward(target: LevelTarget, reward: LevelReward): Promise<void>;
  removeReward(target: LevelTarget, level: number, roleId: string): Promise<boolean>;
  ignores(target: LevelTarget): Promise<readonly LevelSubject[]>;
  setIgnored(target: LevelTarget, subject: LevelSubject, ignored: boolean): Promise<void>;
  modifiers(target: LevelTarget): Promise<readonly LevelModifier[]>;
  setModifier(target: LevelTarget, modifier: LevelModifier): Promise<void>;
}

export interface LevelConfigurationAdapter {
  read(target: LevelTarget): Promise<LevelConfiguration>;
}

export interface LevelRoleAdapter extends RoleGrantReader {
  validateRewardRole(target: LevelTarget, roleId: string): Promise<void>;
  setRoles(
    target: LevelTarget,
    memberId: string,
    add: readonly string[],
    remove: readonly string[],
  ): Promise<void>;
}

export interface LevelAnnouncementAdapter {
  announceLevelUp(
    target: LevelTarget,
    memberId: string,
    level: number,
    channels: readonly string[],
  ): Promise<void>;
}

export interface LevelLimitAdapter {
  maximumRewards(target: LevelTarget): Promise<number>;
  maximumModifiers(target: LevelTarget): Promise<number>;
}

export interface LevelRandomAdapter {
  betweenInclusive(minimum: number, maximum: number): number;
}

export interface MessageXpInput {
  memberId: string;
  channelId: string;
  roleIds: readonly string[];
  content: string;
  isBot?: boolean;
  isCommand?: boolean;
  occurredAt?: Date;
}

export interface VoiceXpInput {
  memberId: string;
  elapsedMinutes: number;
  deafened: boolean;
  otherNonBotMembers: number;
  inAfkChannel: boolean;
  sessionXp: number;
}

export interface XpProgress {
  member: MemberXp;
  awarded: number;
  previousLevel: number;
  level: number;
  pendingFlush: boolean;
}

export interface LevelProfile {
  member: MemberXp;
  level: number;
  totalXp: number;
  nextLevelXp: number;
  rank: number;
}

interface DirtyMember {
  member: MemberXp;
  previousLevel: number;
  channelId: string | undefined;
}

export class MemoryLevelStore implements LevelStore {
  private readonly members = new Map<string, MemberXp>();
  private readonly rewardRecords = new Map<string, Map<string, LevelReward>>();
  private readonly ignored = new Map<string, Map<string, LevelSubject>>();
  private readonly modifierRecords = new Map<string, Map<string, LevelModifier>>();

  async getMember(target: LevelTarget, memberId: string): Promise<MemberXp | undefined> {
    const member = this.members.get(memberKey(target, memberId));
    return member ? cloneMember(member) : undefined;
  }

  async saveMembers(members: readonly MemberXp[]): Promise<void> {
    for (const member of members) {
      this.members.set(memberKey(member, member.memberId), cloneMember(member));
    }
  }

  async listMembers(
    target: LevelTarget,
    order: "total" | "text" | "voice",
    limit: number,
  ): Promise<readonly MemberXp[]> {
    return [...this.members.values()]
      .filter((member) => member.botId === target.botId && member.guildId === target.guildId)
      .sort((left, right) => xpValue(right, order) - xpValue(left, order))
      .slice(0, Math.max(0, limit))
      .map(cloneMember);
  }

  async rewards(target: LevelTarget): Promise<readonly LevelReward[]> {
    return [...(this.rewardRecords.get(targetKey(target))?.values() ?? [])]
      .map((reward) => ({ ...reward }))
      .sort((left, right) => left.level - right.level || left.roleId.localeCompare(right.roleId));
  }

  async addReward(target: LevelTarget, reward: LevelReward): Promise<void> {
    const records = this.rewardRecords.get(targetKey(target)) ?? new Map<string, LevelReward>();
    records.set(`${reward.level}:${reward.roleId}`, { ...reward });
    this.rewardRecords.set(targetKey(target), records);
  }

  async removeReward(target: LevelTarget, level: number, roleId: string): Promise<boolean> {
    return this.rewardRecords.get(targetKey(target))?.delete(`${level}:${roleId}`) ?? false;
  }

  async ignores(target: LevelTarget): Promise<readonly LevelSubject[]> {
    return [...(this.ignored.get(targetKey(target))?.values() ?? [])].map((subject) => ({
      ...subject,
    }));
  }

  async setIgnored(target: LevelTarget, subject: LevelSubject, ignored: boolean): Promise<void> {
    const records = this.ignored.get(targetKey(target)) ?? new Map<string, LevelSubject>();
    const key = `${subject.type}:${subject.id}`;
    if (ignored) {
      records.set(key, { ...subject });
    } else {
      records.delete(key);
    }
    this.ignored.set(targetKey(target), records);
  }

  async modifiers(target: LevelTarget): Promise<readonly LevelModifier[]> {
    return [...(this.modifierRecords.get(targetKey(target))?.values() ?? [])].map((modifier) => ({
      ...modifier,
    }));
  }

  async setModifier(target: LevelTarget, modifier: LevelModifier): Promise<void> {
    const records = this.modifierRecords.get(targetKey(target)) ?? new Map<string, LevelModifier>();
    records.set(`${modifier.type}:${modifier.id}`, { ...modifier });
    this.modifierRecords.set(targetKey(target), records);
  }
}

export class LevelService {
  private readonly store: LevelStore;
  private readonly configuration: LevelConfigurationAdapter;
  private readonly roles: LevelRoleAdapter;
  private readonly announcements: LevelAnnouncementAdapter;
  private readonly limits: LevelLimitAdapter;
  private readonly random: LevelRandomAdapter;
  private readonly dirty = new Map<string, DirtyMember>();

  constructor(
    store: LevelStore,
    configuration: LevelConfigurationAdapter,
    roles: LevelRoleAdapter,
    announcements: LevelAnnouncementAdapter,
    limits: LevelLimitAdapter,
    random: LevelRandomAdapter = {
      betweenInclusive: (minimum, maximum) =>
        Math.floor(Math.random() * (maximum - minimum + 1)) + minimum,
    },
  ) {
    this.store = store;
    this.configuration = configuration;
    this.roles = roles;
    this.announcements = announcements;
    this.limits = limits;
    this.random = random;
  }

  async recordMessage(target: LevelTarget, input: MessageXpInput): Promise<XpProgress | undefined> {
    const config = await this.configuration.read(target);
    if (
      !config.enabled ||
      input.isBot ||
      input.isCommand ||
      input.content.trim().length < config.minimumMessageLength
    ) {
      return undefined;
    }
    if (
      await this.isIgnored(target, {
        channelId: input.channelId,
        memberId: input.memberId,
        roleIds: input.roleIds,
      })
    ) {
      return undefined;
    }
    const occurredAt = input.occurredAt ?? new Date();
    const member = await this.cachedMember(target, input.memberId);
    if (
      member.lastMessageAt &&
      occurredAt.getTime() - member.lastMessageAt.getTime() < config.messageCooldownSeconds * 1_000
    ) {
      return undefined;
    }
    const previousLevel = levelForXp(member.textXp + member.voiceXp);
    const base = this.random.betweenInclusive(config.messageMinimum, config.messageMaximum);
    const multiplier = await this.multiplier(target, input.channelId, input.roleIds, config);
    const awarded = Math.max(0, Math.round(base * multiplier));
    member.textXp += awarded;
    member.lastMessageAt = new Date(occurredAt);
    member.updatedAt = new Date(occurredAt);
    this.markDirty(target, member, previousLevel, input.channelId);
    return {
      member: cloneMember(member),
      awarded,
      previousLevel,
      level: levelForXp(member.textXp + member.voiceXp),
      pendingFlush: true,
    };
  }

  async recordVoice(target: LevelTarget, input: VoiceXpInput): Promise<XpProgress | undefined> {
    const config = await this.configuration.read(target);
    if (
      !config.enabled ||
      input.deafened ||
      input.inAfkChannel ||
      input.otherNonBotMembers < 1 ||
      input.elapsedMinutes < config.voiceMinimumMinutes
    ) {
      return undefined;
    }
    const fullMinutes = Math.floor(input.elapsedMinutes);
    const remaining = Math.max(0, config.voiceSessionCap - input.sessionXp);
    const awarded = Math.min(fullMinutes * config.voiceXpPerMinute, remaining);
    if (awarded <= 0) {
      return undefined;
    }
    const member = await this.cachedMember(target, input.memberId);
    const previousLevel = levelForXp(member.textXp + member.voiceXp);
    member.voiceXp += awarded;
    member.updatedAt = new Date();
    this.markDirty(target, member, previousLevel, undefined);
    return {
      member: cloneMember(member),
      awarded,
      previousLevel,
      level: levelForXp(member.textXp + member.voiceXp),
      pendingFlush: true,
    };
  }

  async setLevel(target: LevelTarget, memberId: string, level: number): Promise<MemberXp> {
    if (!Number.isInteger(level) || level < 0 || level > 100_000) {
      throw new Error("The level must be an integer from 0 to 100,000.");
    }
    const member = await this.cachedMember(target, memberId);
    const previousLevel = levelForXp(member.textXp + member.voiceXp);
    const total = xpAtLevel(level);
    member.textXp = total;
    member.voiceXp = 0;
    member.updatedAt = new Date();
    this.markDirty(target, member, previousLevel, undefined);
    return cloneMember(member);
  }

  async addReward(target: LevelTarget, reward: LevelReward): Promise<void> {
    if (!Number.isInteger(reward.level) || reward.level < 1 || reward.level > 100_000) {
      throw new Error("Reward levels must be positive integers no higher than 100,000.");
    }
    await this.roles.validateRewardRole(target, reward.roleId);
    if (
      (await this.store.rewards(target)).some(
        (entry) => entry.level === reward.level && entry.roleId === reward.roleId,
      )
    ) {
      throw new Error("That role is already assigned at this level.");
    }
    if ((await this.store.rewards(target)).length >= (await this.limits.maximumRewards(target))) {
      throw new Error("This server reached its level-reward limit.");
    }
    await this.store.addReward(target, reward);
  }

  async rewards(target: LevelTarget): Promise<readonly LevelReward[]> {
    return this.store.rewards(target);
  }

  async removeReward(target: LevelTarget, level: number, roleId: string): Promise<boolean> {
    return this.store.removeReward(target, level, roleId);
  }

  async setIgnored(target: LevelTarget, subject: LevelSubject, ignored = true): Promise<void> {
    await this.store.setIgnored(target, subject, ignored);
  }

  async setModifier(target: LevelTarget, modifier: LevelModifier): Promise<void> {
    if (!Number.isFinite(modifier.factor) || modifier.factor <= 0 || modifier.factor > 5) {
      throw new Error("An XP multiplier must be greater than zero and no higher than 5.");
    }
    const existing = await this.store.modifiers(target);
    if (
      !existing.some((entry) => entry.type === modifier.type && entry.id === modifier.id) &&
      existing.length >= (await this.limits.maximumModifiers(target))
    ) {
      throw new Error("This server reached its XP-multiplier limit.");
    }
    await this.store.setModifier(target, { ...modifier });
  }

  async flush(target: LevelTarget): Promise<number> {
    const prefix = `${target.botId}:${target.guildId}:`;
    const entries = [...this.dirty.entries()].filter(([key]) => key.startsWith(prefix));
    if (entries.length === 0) {
      return 0;
    }
    const members = entries.map(([, entry]) => entry.member);
    await this.store.saveMembers(members);
    for (const [key, entry] of entries) {
      const level = levelForXp(entry.member.textXp + entry.member.voiceXp);
      await this.syncRewards(target, entry.member.memberId);
      if (level > entry.previousLevel) {
        await this.announcements.announceLevelUp(
          target,
          entry.member.memberId,
          level,
          entry.channelId ? [entry.channelId] : [],
        );
      }
      this.dirty.delete(key);
    }
    return entries.length;
  }

  async syncRewards(target: LevelTarget, memberId: string): Promise<readonly string[]> {
    const member =
      (await this.store.getMember(target, memberId)) ?? (await this.cachedMember(target, memberId));
    const config = await this.configuration.read(target);
    const level = levelForXp(member.textXp + member.voiceXp);
    const rewards = (await this.store.rewards(target)).filter((reward) => reward.level <= level);
    const keep = config.stackRewards
      ? rewards.map((reward) => reward.roleId)
      : rewards.length > 0
        ? [
            rewards.reduce((highest, reward) => (reward.level >= highest.level ? reward : highest))
              .roleId,
          ]
        : [];
    const all = (await this.store.rewards(target)).map((reward) => reward.roleId);
    const remove = [...new Set(all.filter((roleId) => !keep.includes(roleId)))];
    for (const roleId of keep) await this.roles.validateRewardRole(target, roleId);
    await assertRoleGrants(this.roles, target.guildId, memberId, keep);
    await this.roles.setRoles(target, memberId, keep, remove);
    return [...new Set(keep)];
  }

  async rank(target: LevelTarget, memberId: string): Promise<LevelProfile> {
    const member =
      this.dirty.get(memberKey(target, memberId))?.member ??
      (await this.store.getMember(target, memberId)) ??
      defaultMember(target, memberId);
    const totalXp = member.textXp + member.voiceXp;
    const leaderboard = await this.store.listMembers(target, "total", 10_000);
    return {
      member: cloneMember(member),
      level: levelForXp(totalXp),
      totalXp,
      nextLevelXp: xpAtLevel(levelForXp(totalXp) + 1),
      rank:
        leaderboard.findIndex((entry) => entry.memberId === memberId) >= 0
          ? leaderboard.findIndex((entry) => entry.memberId === memberId) + 1
          : leaderboard.length + 1,
    };
  }

  async leaderboard(
    target: LevelTarget,
    order: "total" | "text" | "voice",
    limit = 10,
  ): Promise<readonly LevelProfile[]> {
    const members = await this.store.listMembers(target, order, Math.min(100, Math.max(1, limit)));
    return members.map((member, index) => {
      const totalXp = member.textXp + member.voiceXp;
      return {
        member: cloneMember(member),
        totalXp,
        level: levelForXp(totalXp),
        nextLevelXp: xpAtLevel(levelForXp(totalXp) + 1),
        rank: index + 1,
      };
    });
  }

  private async isIgnored(
    target: LevelTarget,
    input: { channelId: string; memberId: string; roleIds: readonly string[] },
  ): Promise<boolean> {
    const ignored = await this.store.ignores(target);
    return ignored.some(
      (subject) =>
        (subject.type === "channel" && subject.id === input.channelId) ||
        (subject.type === "member" && subject.id === input.memberId) ||
        (subject.type === "role" && input.roleIds.includes(subject.id)),
    );
  }

  private async multiplier(
    target: LevelTarget,
    channelId: string,
    roleIds: readonly string[],
    config: LevelConfiguration,
  ): Promise<number> {
    let multiplier = 1;
    for (const entry of await this.store.modifiers(target)) {
      if (
        (entry.type === "channel" && entry.id === channelId) ||
        (entry.type === "role" && roleIds.includes(entry.id))
      ) {
        multiplier *= entry.factor;
      }
    }
    return Math.min(config.multiplierCap, Math.max(0, multiplier));
  }

  private async cachedMember(target: LevelTarget, memberId: string): Promise<MemberXp> {
    const dirty = this.dirty.get(memberKey(target, memberId));
    if (dirty) {
      return dirty.member;
    }
    return cloneMember(
      (await this.store.getMember(target, memberId)) ?? defaultMember(target, memberId),
    );
  }

  private markDirty(
    target: LevelTarget,
    member: MemberXp,
    previousLevel: number,
    channelId: string | undefined,
  ): void {
    const key = memberKey(target, member.memberId);
    const existing = this.dirty.get(key);
    this.dirty.set(key, {
      member,
      previousLevel: existing?.previousLevel ?? previousLevel,
      channelId: channelId ?? existing?.channelId,
    });
  }
}

export function xpForLevel(level: number): number {
  return 5 * level ** 2 + 50 * level + 100;
}

export function xpAtLevel(level: number): number {
  let total = 0;
  for (let current = 0; current < level; current += 1) {
    total += xpForLevel(current);
  }
  return total;
}

export function levelForXp(xp: number): number {
  let level = 0;
  let remaining = Math.max(0, Math.floor(xp));
  while (remaining >= xpForLevel(level)) {
    remaining -= xpForLevel(level);
    level += 1;
  }
  return level;
}

export function registerLevelJobs(coordinator: JobCoordinator, service: LevelService): void {
  coordinator.register("levels.flush-xp", async (job: ScheduledJob) => {
    const target = parseJobTarget(job.payload);
    await service.flush(target);
  });
}

function parseJobTarget(payload: JsonObject): LevelTarget {
  if (typeof payload["botId"] !== "string" || typeof payload["guildId"] !== "string") {
    throw new Error("Levels job payload is invalid.");
  }
  return { botId: payload["botId"], guildId: payload["guildId"] };
}

function targetKey(target: LevelTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function memberKey(target: LevelTarget, memberId: string): string {
  return `${targetKey(target)}:${memberId}`;
}

function defaultMember(target: LevelTarget, memberId: string): MemberXp {
  return {
    botId: target.botId,
    guildId: target.guildId,
    memberId,
    textXp: 0,
    voiceXp: 0,
    lastMessageAt: null,
    updatedAt: new Date(0),
  };
}

function cloneMember(member: MemberXp): MemberXp {
  return {
    ...member,
    lastMessageAt: member.lastMessageAt ? new Date(member.lastMessageAt) : null,
    updatedAt: new Date(member.updatedAt),
  };
}

function xpValue(member: MemberXp, order: "total" | "text" | "voice"): number {
  if (order === "text") {
    return member.textXp;
  }
  if (order === "voice") {
    return member.voiceXp;
  }
  return member.textXp + member.voiceXp;
}
