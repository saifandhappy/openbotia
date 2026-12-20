import { assertRoleGrants, type RoleGrantReader } from "@openbotia/core";
import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface InviteTarget {
  botId: string;
  guildId: string;
}

export interface InviteConfiguration {
  enabled: boolean;
  fakeAccountAgeDays: number;
  countRejoins: boolean;
}

export const DEFAULT_INVITE_CONFIGURATION: InviteConfiguration = {
  enabled: false,
  fakeAccountAgeDays: 7,
  countRejoins: false,
};

export interface InviteSnapshot {
  code: string;
  inviterId: string | null;
  uses: number;
  maxUses: number | null;
  expiresAt: Date | null;
}

export type InviteSource = "invite" | "vanity" | "discovery" | "oauth" | "unknown" | "uncertain";

export interface InviteJoin {
  id: string;
  botId: string;
  guildId: string;
  memberId: string;
  inviterId: string | null;
  inviteCode: string | null;
  source: InviteSource;
  joinedAt: Date;
  leftAt: Date | null;
  fake: boolean;
  fakeReason: string | null;
  uncertainty: boolean;
}

export interface InviteReward {
  threshold: number;
  roleId: string;
}

export interface InviteTotals {
  memberId: string;
  joined: number;
  left: number;
  fake: number;
  bonus: number;
  net: number;
}

export interface InviteStore {
  snapshots(target: InviteTarget): Promise<readonly InviteSnapshot[]>;
  saveSnapshots(target: InviteTarget, snapshots: readonly InviteSnapshot[]): Promise<void>;
  joins(target: InviteTarget): Promise<readonly InviteJoin[]>;
  joinsForMember(target: InviteTarget, memberId: string): Promise<readonly InviteJoin[]>;
  joinsForInviter(target: InviteTarget, inviterId: string): Promise<readonly InviteJoin[]>;
  currentJoin(target: InviteTarget, memberId: string): Promise<InviteJoin | undefined>;
  saveJoin(join: InviteJoin): Promise<void>;
  bonus(target: InviteTarget, memberId: string): Promise<number>;
  adjustBonus(target: InviteTarget, memberId: string, amount: number): Promise<number>;
  rewards(target: InviteTarget): Promise<readonly InviteReward[]>;
  addReward(target: InviteTarget, reward: InviteReward): Promise<void>;
  removeReward(target: InviteTarget, threshold: number, roleId: string): Promise<boolean>;
}

export interface InviteConfigurationAdapter {
  read(target: InviteTarget): Promise<InviteConfiguration>;
}

export interface InviteDiscordAdapter extends RoleGrantReader {
  listInvites(target: InviteTarget): Promise<readonly InviteSnapshot[]>;
  validateRewardRole(target: InviteTarget, roleId: string): Promise<void>;
  setRoles(
    target: InviteTarget,
    memberId: string,
    add: readonly string[],
    remove: readonly string[],
  ): Promise<void>;
}

export interface InviteLimitAdapter {
  maximumRewards(target: InviteTarget): Promise<number>;
}

export interface InviteJoinInput {
  memberId: string;
  accountCreatedAt: Date;
  joinedAt?: Date;
  sourceHint?: Exclude<InviteSource, "invite" | "uncertain" | "unknown">;
}

export class MemoryInviteStore implements InviteStore {
  private readonly inviteRecords = new Map<string, InviteSnapshot[]>();
  private readonly joinRecords = new Map<string, InviteJoin>();
  private readonly bonuses = new Map<string, number>();
  private readonly rewardRecords = new Map<string, Map<string, InviteReward>>();

  async snapshots(target: InviteTarget): Promise<readonly InviteSnapshot[]> {
    return (this.inviteRecords.get(targetKey(target)) ?? []).map(cloneSnapshot);
  }

  async saveSnapshots(target: InviteTarget, snapshots: readonly InviteSnapshot[]): Promise<void> {
    this.inviteRecords.set(targetKey(target), snapshots.map(cloneSnapshot));
  }

  async joins(target: InviteTarget): Promise<readonly InviteJoin[]> {
    return [...this.joinRecords.values()].filter(sameTarget(target)).map(cloneJoin);
  }

  async joinsForMember(target: InviteTarget, memberId: string): Promise<readonly InviteJoin[]> {
    return (await this.joins(target)).filter((join) => join.memberId === memberId);
  }

  async joinsForInviter(target: InviteTarget, inviterId: string): Promise<readonly InviteJoin[]> {
    return (await this.joins(target)).filter((join) => join.inviterId === inviterId);
  }

  async currentJoin(target: InviteTarget, memberId: string): Promise<InviteJoin | undefined> {
    const join = (await this.joinsForMember(target, memberId))
      .filter((candidate) => !candidate.leftAt)
      .sort((left, right) => right.joinedAt.getTime() - left.joinedAt.getTime())[0];
    return join ? cloneJoin(join) : undefined;
  }

  async saveJoin(join: InviteJoin): Promise<void> {
    this.joinRecords.set(join.id, cloneJoin(join));
  }

  async bonus(target: InviteTarget, memberId: string): Promise<number> {
    return this.bonuses.get(`${targetKey(target)}:${memberId}`) ?? 0;
  }

  async adjustBonus(target: InviteTarget, memberId: string, amount: number): Promise<number> {
    if (!Number.isSafeInteger(amount)) {
      throw new Error("Invite bonus adjustments must be safe integers.");
    }
    const key = `${targetKey(target)}:${memberId}`;
    const next = (this.bonuses.get(key) ?? 0) + amount;
    this.bonuses.set(key, next);
    return next;
  }

  async rewards(target: InviteTarget): Promise<readonly InviteReward[]> {
    return [...(this.rewardRecords.get(targetKey(target))?.values() ?? [])].map((reward) => ({
      ...reward,
    }));
  }

  async addReward(target: InviteTarget, reward: InviteReward): Promise<void> {
    const records = this.rewardRecords.get(targetKey(target)) ?? new Map<string, InviteReward>();
    records.set(`${reward.threshold}:${reward.roleId}`, { ...reward });
    this.rewardRecords.set(targetKey(target), records);
  }

  async removeReward(target: InviteTarget, threshold: number, roleId: string): Promise<boolean> {
    return this.rewardRecords.get(targetKey(target))?.delete(`${threshold}:${roleId}`) ?? false;
  }
}

export class InviteTrackingService {
  private readonly store: InviteStore;
  private readonly configuration: InviteConfigurationAdapter;
  private readonly discord: InviteDiscordAdapter;
  private readonly limits: InviteLimitAdapter;

  constructor(
    store: InviteStore,
    configuration: InviteConfigurationAdapter,
    discord: InviteDiscordAdapter,
    limits: InviteLimitAdapter,
  ) {
    this.store = store;
    this.configuration = configuration;
    this.discord = discord;
    this.limits = limits;
  }

  async refresh(target: InviteTarget): Promise<readonly InviteSnapshot[]> {
    const snapshots = await this.discord.listInvites(target);
    await this.store.saveSnapshots(target, snapshots);
    return snapshots.map(cloneSnapshot);
  }

  async memberJoined(target: InviteTarget, input: InviteJoinInput): Promise<InviteJoin> {
    const configuration = await this.configuration.read(target);
    const previousSnapshots = await this.store.snapshots(target);
    const currentSnapshots = await this.discord.listInvites(target);
    const candidate = input.sourceHint
      ? undefined
      : attributeInvite(previousSnapshots, currentSnapshots);
    await this.store.saveSnapshots(target, currentSnapshots);

    const history = await this.store.joinsForMember(target, input.memberId);
    const joinedAt = input.joinedAt ?? new Date();
    const accountAgeMs = joinedAt.getTime() - input.accountCreatedAt.getTime();
    let fakeReason: string | null = null;
    if (accountAgeMs < configuration.fakeAccountAgeDays * 86_400_000) {
      fakeReason = "young_account";
    } else if (history.length > 0 && !configuration.countRejoins) {
      fakeReason = "rejoin";
    }
    let source: InviteSource = "unknown";
    if (input.sourceHint) {
      source = input.sourceHint;
    } else if (candidate?.uncertain) {
      source = "uncertain";
    } else if (candidate?.invite) {
      source = "invite";
    }
    const join: InviteJoin = {
      id: crypto.randomUUID(),
      ...target,
      memberId: input.memberId,
      inviterId: candidate?.invite?.inviterId ?? null,
      inviteCode: candidate?.invite?.code ?? null,
      source,
      joinedAt: new Date(joinedAt),
      leftAt: null,
      fake: fakeReason !== null,
      fakeReason,
      uncertainty: source === "uncertain",
    };
    await this.store.saveJoin(join);
    if (join.inviterId) {
      await this.syncRewards(target, join.inviterId);
    }
    return cloneJoin(join);
  }

  async memberLeft(
    target: InviteTarget,
    memberId: string,
    leftAt = new Date(),
  ): Promise<InviteJoin | undefined> {
    const join = await this.store.currentJoin(target, memberId);
    if (!join) {
      return undefined;
    }
    join.leftAt = new Date(leftAt);
    await this.store.saveJoin(join);
    if (join.inviterId) {
      await this.syncRewards(target, join.inviterId);
    }
    return cloneJoin(join);
  }

  async totals(target: InviteTarget, memberId: string): Promise<InviteTotals> {
    const joins = await this.store.joinsForInviter(target, memberId);
    const joined = joins.length;
    const left = joins.filter((join) => join.leftAt !== null).length;
    const fake = joins.filter((join) => join.fake).length;
    const bonus = await this.store.bonus(target, memberId);
    return {
      memberId,
      joined,
      left,
      fake,
      bonus,
      net: joined - left - fake + bonus,
    };
  }

  async invitedBy(target: InviteTarget, memberId: string): Promise<InviteJoin | undefined> {
    return [...(await this.store.joinsForMember(target, memberId))].sort(
      (left, right) => right.joinedAt.getTime() - left.joinedAt.getTime(),
    )[0];
  }

  async listInvited(target: InviteTarget, inviterId: string): Promise<readonly InviteJoin[]> {
    return this.store.joinsForInviter(target, inviterId);
  }

  async bonus(target: InviteTarget, memberId: string, amount: number): Promise<InviteTotals> {
    await this.store.adjustBonus(target, memberId, amount);
    await this.syncRewards(target, memberId);
    return this.totals(target, memberId);
  }

  async leaderboard(target: InviteTarget, limit = 10): Promise<readonly InviteTotals[]> {
    const inviterIds = new Set<string>();
    for (const join of await this.store.joins(target)) {
      if (join.inviterId) {
        inviterIds.add(join.inviterId);
      }
    }
    const totals = await Promise.all(
      [...inviterIds].map((memberId) => this.totals(target, memberId)),
    );
    return totals
      .sort((left, right) => right.net - left.net || left.memberId.localeCompare(right.memberId))
      .slice(0, Math.min(100, Math.max(1, limit)));
  }

  async addReward(target: InviteTarget, reward: InviteReward): Promise<void> {
    if (!Number.isInteger(reward.threshold) || reward.threshold < 0) {
      throw new Error("Invite reward thresholds must be non-negative integers.");
    }
    await this.discord.validateRewardRole(target, reward.roleId);
    const existing = await this.store.rewards(target);
    if (
      existing.some(
        (candidate) =>
          candidate.threshold === reward.threshold && candidate.roleId === reward.roleId,
      )
    ) {
      throw new Error("That invite reward already exists.");
    }
    if (existing.length >= (await this.limits.maximumRewards(target))) {
      throw new Error("This server reached its invite-reward limit.");
    }
    await this.store.addReward(target, reward);
  }

  async removeReward(target: InviteTarget, threshold: number, roleId: string): Promise<boolean> {
    return this.store.removeReward(target, threshold, roleId);
  }

  async syncRewards(target: InviteTarget, memberId: string): Promise<readonly string[]> {
    const totals = await this.totals(target, memberId);
    const rewards = await this.store.rewards(target);
    const add = rewards
      .filter((reward) => reward.threshold <= totals.net)
      .map((reward) => reward.roleId);
    const remove = rewards
      .filter((reward) => reward.threshold > totals.net)
      .map((reward) => reward.roleId);
    for (const roleId of add) await this.discord.validateRewardRole(target, roleId);
    await assertRoleGrants(this.discord, target.guildId, memberId, add);
    await this.discord.setRoles(target, memberId, add, remove);
    return [...new Set(add)];
  }
}

export function registerInviteTrackingJobs(
  coordinator: JobCoordinator,
  service: InviteTrackingService,
): void {
  coordinator.register("invites.refresh-cache", async (job: ScheduledJob) => {
    await service.refresh(parseTarget(job.payload));
  });
}

function attributeInvite(
  before: readonly InviteSnapshot[],
  after: readonly InviteSnapshot[],
): { invite: InviteSnapshot; uncertain: boolean } | undefined {
  const previous = new Map(before.map((invite) => [invite.code, invite]));
  const afterCodes = new Set(after.map((invite) => invite.code));
  const candidates: InviteSnapshot[] = [];
  for (const invite of after) {
    const old = previous.get(invite.code);
    if (old && invite.uses > old.uses) {
      candidates.push(invite);
    }
  }
  for (const invite of before) {
    if (
      !afterCodes.has(invite.code) &&
      invite.maxUses !== null &&
      invite.uses + 1 >= invite.maxUses
    ) {
      candidates.push(invite);
    }
  }
  if (candidates.length === 0) {
    return undefined;
  }
  if (candidates.length === 1) {
    return { invite: candidates[0]!, uncertain: false };
  }
  return { invite: candidates[0]!, uncertain: true };
}

function parseTarget(payload: JsonObject): InviteTarget {
  if (typeof payload["botId"] !== "string" || typeof payload["guildId"] !== "string") {
    throw new Error("Invite tracking job payload is invalid.");
  }
  return { botId: payload["botId"], guildId: payload["guildId"] };
}

function targetKey(target: InviteTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function sameTarget<T extends InviteTarget>(target: InviteTarget): (candidate: T) => boolean {
  return (candidate) => candidate.botId === target.botId && candidate.guildId === target.guildId;
}

function cloneSnapshot(snapshot: InviteSnapshot): InviteSnapshot {
  return {
    ...snapshot,
    expiresAt: snapshot.expiresAt ? new Date(snapshot.expiresAt) : null,
  };
}

function cloneJoin(join: InviteJoin): InviteJoin {
  return {
    ...join,
    joinedAt: new Date(join.joinedAt),
    leftAt: join.leftAt ? new Date(join.leftAt) : null,
  };
}
