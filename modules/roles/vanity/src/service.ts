import { assertRoleGrants, type RoleGrantReader } from "@openbotia/core";
import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface VanityTarget {
  botId: string;
  guildId: string;
}

export interface VanityRule {
  botId: string;
  guildId: string;
  pattern: string | null;
  strictMatching: boolean;
  offlineGraceHours: number;
  vanityRoleIds: readonly string[];
  vanityChannelId: string | null;
  vanityMessage: string;
  tagRoleIds: readonly string[];
  tagChannelId: string | null;
  tagMessage: string;
  updatedAt: Date;
}

export interface VanityRewardState {
  botId: string;
  guildId: string;
  memberId: string;
  vanityMatched: boolean;
  tagMatched: boolean;
  matchedAt: Date | null;
  offlineAt: Date | null;
  removeAfter: Date | null;
  updatedAt: Date;
}

export interface VanityThankRecord {
  memberId: string;
  kind: "vanity" | "tag";
  sentAt: Date;
}

export interface VanityStore {
  rule(target: VanityTarget): Promise<VanityRule | undefined>;
  saveRule(rule: VanityRule): Promise<void>;
  state(target: VanityTarget, memberId: string): Promise<VanityRewardState | undefined>;
  states(target: VanityTarget): Promise<readonly VanityRewardState[]>;
  saveState(state: VanityRewardState): Promise<void>;
  thanks(
    target: VanityTarget,
    memberId: string,
    since: Date,
  ): Promise<readonly VanityThankRecord[]>;
  saveThank(
    target: VanityTarget,
    memberId: string,
    kind: "vanity" | "tag",
    sentAt: Date,
  ): Promise<void>;
}

export interface VanityEntitlementAdapter {
  presenceWorkerAvailable(target: VanityTarget): Promise<boolean>;
}

export interface VanityLimitAdapter {
  maximumVanityRoles(target: VanityTarget): Promise<number>;
  maximumTagRoles(target: VanityTarget): Promise<number>;
}

export interface VanityDiscordAdapter extends RoleGrantReader {
  validateRewardRole(target: VanityTarget, roleId: string): Promise<void>;
  setRoles(
    target: VanityTarget,
    memberId: string,
    add: readonly string[],
    remove: readonly string[],
  ): Promise<void>;
  currentCustomStatus(target: VanityTarget, memberId: string): Promise<string | null>;
  sendThankYou(
    target: VanityTarget,
    channelId: string,
    script: string,
    memberId: string,
    kind: "vanity" | "tag",
  ): Promise<void>;
}

export interface VanitySchedulerAdapter {
  schedule(
    id: string,
    type: "vanity.thank-you" | "vanity.offline-expiry",
    runAt: Date,
    target: VanityTarget,
    memberId: string,
  ): Promise<void>;
}

export interface PresenceEvaluation {
  memberId: string;
  customStatus: string | null;
  online: boolean;
  now?: Date;
}

export class MemoryVanityStore implements VanityStore {
  private readonly rules = new Map<string, VanityRule>();
  private readonly memberStates = new Map<string, VanityRewardState>();
  private readonly thankRecords = new Map<string, VanityThankRecord[]>();

  async rule(target: VanityTarget): Promise<VanityRule | undefined> {
    const rule = this.rules.get(targetKey(target));
    return rule ? cloneRule(rule) : undefined;
  }

  async saveRule(rule: VanityRule): Promise<void> {
    this.rules.set(targetKey(rule), cloneRule(rule));
  }

  async state(target: VanityTarget, memberId: string): Promise<VanityRewardState | undefined> {
    const state = this.memberStates.get(`${targetKey(target)}:${memberId}`);
    return state ? cloneState(state) : undefined;
  }

  async states(target: VanityTarget): Promise<readonly VanityRewardState[]> {
    return [...this.memberStates.values()]
      .filter((state) => state.botId === target.botId && state.guildId === target.guildId)
      .map(cloneState);
  }

  async saveState(state: VanityRewardState): Promise<void> {
    this.memberStates.set(`${targetKey(state)}:${state.memberId}`, cloneState(state));
  }

  async thanks(
    target: VanityTarget,
    memberId: string,
    since: Date,
  ): Promise<readonly VanityThankRecord[]> {
    return (this.thankRecords.get(`${targetKey(target)}:${memberId}`) ?? [])
      .filter((record) => record.sentAt >= since)
      .map((record) => ({ ...record, sentAt: new Date(record.sentAt) }));
  }

  async saveThank(
    target: VanityTarget,
    memberId: string,
    kind: "vanity" | "tag",
    sentAt: Date,
  ): Promise<void> {
    const key = `${targetKey(target)}:${memberId}`;
    const records = this.thankRecords.get(key) ?? [];
    records.push({ memberId, kind, sentAt: new Date(sentAt) });
    this.thankRecords.set(key, records);
  }
}

export class VanityRewardService {
  private readonly store: VanityStore;
  private readonly entitlements: VanityEntitlementAdapter;
  private readonly limits: VanityLimitAdapter;
  private readonly discord: VanityDiscordAdapter;
  private readonly scheduler: VanitySchedulerAdapter;

  constructor(
    store: VanityStore,
    entitlements: VanityEntitlementAdapter,
    limits: VanityLimitAdapter,
    discord: VanityDiscordAdapter,
    scheduler: VanitySchedulerAdapter,
  ) {
    this.store = store;
    this.entitlements = entitlements;
    this.limits = limits;
    this.discord = discord;
    this.scheduler = scheduler;
  }

  async setPattern(target: VanityTarget, patternInput: string): Promise<VanityRule> {
    if (!(await this.entitlements.presenceWorkerAvailable(target))) {
      throw new Error("This instance has no presence worker for custom-status rewards.");
    }
    const pattern = patternInput.trim();
    if (pattern.length === 0 || pattern.length > 100) {
      throw new Error("A vanity pattern must contain 1 to 100 characters.");
    }
    const rule = await this.loadRule(target);
    rule.pattern = pattern;
    rule.updatedAt = new Date();
    await this.store.saveRule(rule);
    return cloneRule(rule);
  }

  async addRole(target: VanityTarget, kind: "vanity" | "tag", roleId: string): Promise<VanityRule> {
    await this.discord.validateRewardRole(target, roleId);
    const rule = await this.loadRule(target);
    const roles = kind === "vanity" ? rule.vanityRoleIds : rule.tagRoleIds;
    if (roles.includes(roleId)) {
      throw new Error("That reward role is already configured.");
    }
    const limit =
      kind === "vanity"
        ? await this.limits.maximumVanityRoles(target)
        : await this.limits.maximumTagRoles(target);
    if (roles.length >= limit) {
      throw new Error(`This server reached its ${kind}-reward role limit.`);
    }
    if (kind === "vanity") {
      rule.vanityRoleIds = [...roles, roleId];
    } else {
      rule.tagRoleIds = [...roles, roleId];
    }
    rule.updatedAt = new Date();
    await this.store.saveRule(rule);
    return cloneRule(rule);
  }

  async removeRole(
    target: VanityTarget,
    kind: "vanity" | "tag",
    roleId: string,
  ): Promise<VanityRule> {
    const rule = await this.loadRule(target);
    if (kind === "vanity") {
      rule.vanityRoleIds = rule.vanityRoleIds.filter((role) => role !== roleId);
    } else {
      rule.tagRoleIds = rule.tagRoleIds.filter((role) => role !== roleId);
    }
    rule.updatedAt = new Date();
    await this.store.saveRule(rule);
    return cloneRule(rule);
  }

  async setStrict(target: VanityTarget, strict: boolean): Promise<VanityRule> {
    const rule = await this.loadRule(target);
    rule.strictMatching = strict;
    rule.updatedAt = new Date();
    await this.store.saveRule(rule);
    return cloneRule(rule);
  }

  async setOfflineGrace(target: VanityTarget, hours: number): Promise<VanityRule> {
    if (!Number.isInteger(hours) || hours < 0 || hours > 720) {
      throw new Error("Offline grace must be an integer from 0 to 720 hours.");
    }
    const rule = await this.loadRule(target);
    rule.offlineGraceHours = hours;
    rule.updatedAt = new Date();
    await this.store.saveRule(rule);
    return cloneRule(rule);
  }

  async evaluatePresence(
    target: VanityTarget,
    input: PresenceEvaluation,
  ): Promise<VanityRewardState> {
    if (!(await this.entitlements.presenceWorkerAvailable(target))) {
      return this.loadState(target, input.memberId);
    }
    const rule = await this.loadRule(target);
    const state = await this.loadState(target, input.memberId);
    const now = input.now ?? new Date();
    const matched = rule.pattern
      ? matchesVanity(input.customStatus ?? "", rule.pattern, rule.strictMatching)
      : false;
    if (matched) {
      const wasMatched = state.vanityMatched;
      state.vanityMatched = true;
      state.matchedAt = state.matchedAt ?? new Date(now);
      state.offlineAt = null;
      state.removeAfter = null;
      if (!wasMatched && rule.vanityChannelId && rule.vanityMessage) {
        await this.scheduler.schedule(
          `${target.botId}:${target.guildId}:vanity-thank:${input.memberId}`,
          "vanity.thank-you",
          new Date(now.getTime() + 15_000),
          target,
          input.memberId,
        );
      }
    } else if (input.online || state.offlineAt === null) {
      if (input.online) {
        state.vanityMatched = false;
      } else if (rule.offlineGraceHours > 0) {
        state.offlineAt = new Date(now);
        state.removeAfter = new Date(now.getTime() + rule.offlineGraceHours * 3_600_000);
        await this.scheduler.schedule(
          `${target.botId}:${target.guildId}:vanity-offline:${input.memberId}`,
          "vanity.offline-expiry",
          state.removeAfter,
          target,
          input.memberId,
        );
      } else {
        state.vanityMatched = false;
      }
    }
    state.updatedAt = new Date(now);
    await this.store.saveState(state);
    await this.syncRoles(target, state);
    return cloneState(state);
  }

  async evaluateTag(
    target: VanityTarget,
    memberId: string,
    tagGuildId: string | null,
    now = new Date(),
  ): Promise<VanityRewardState> {
    const state = await this.loadState(target, memberId);
    state.tagMatched = tagGuildId === target.guildId;
    state.matchedAt = state.tagMatched ? (state.matchedAt ?? new Date(now)) : state.matchedAt;
    state.updatedAt = new Date(now);
    await this.store.saveState(state);
    await this.syncRoles(target, state);
    return cloneState(state);
  }

  async expireOffline(target: VanityTarget, memberId: string, now = new Date()): Promise<boolean> {
    const state = await this.loadState(target, memberId);
    if (!state.removeAfter || state.removeAfter > now || state.offlineAt === null) {
      return false;
    }
    state.vanityMatched = false;
    state.offlineAt = null;
    state.removeAfter = null;
    state.updatedAt = new Date(now);
    await this.store.saveState(state);
    await this.syncRoles(target, state);
    return true;
  }

  async sendThankYou(
    target: VanityTarget,
    memberId: string,
    kind: "vanity" | "tag",
    now = new Date(),
  ): Promise<boolean> {
    const state = await this.loadState(target, memberId);
    if (kind === "vanity") {
      const rule = await this.loadRule(target);
      if (
        !state.vanityMatched ||
        !matchesVanity(
          (await this.discord.currentCustomStatus(target, memberId)) ?? "",
          rule.pattern ?? "",
          rule.strictMatching,
        )
      ) {
        return false;
      }
    }
    if (kind === "tag" && !state.tagMatched) {
      return false;
    }
    const rule = await this.loadRule(target);
    const channelId = kind === "vanity" ? rule.vanityChannelId : rule.tagChannelId;
    const script = kind === "vanity" ? rule.vanityMessage : rule.tagMessage;
    if (!channelId || !script) {
      return false;
    }
    const hourAgo = new Date(now.getTime() - 3_600_000);
    if ((await this.store.thanks(target, memberId, hourAgo)).length >= 3) {
      return false;
    }
    await this.discord.sendThankYou(target, channelId, script, memberId, kind);
    await this.store.saveThank(target, memberId, kind, new Date(now));
    return true;
  }

  async list(target: VanityTarget): Promise<readonly VanityRewardState[]> {
    return (await this.store.states(target)).filter(
      (state) => state.vanityMatched || state.tagMatched,
    );
  }

  async syncMember(target: VanityTarget, memberId: string): Promise<VanityRewardState> {
    const state = await this.loadState(target, memberId);
    await this.syncRoles(target, state);
    return cloneState(state);
  }

  private async syncRoles(target: VanityTarget, state: VanityRewardState): Promise<void> {
    const rule = await this.loadRule(target);
    const add = [
      ...(state.vanityMatched ? rule.vanityRoleIds : []),
      ...(state.tagMatched ? rule.tagRoleIds : []),
    ];
    const remove = [...new Set([...rule.vanityRoleIds, ...rule.tagRoleIds])].filter(
      (role) => !add.includes(role),
    );
    for (const roleId of [...new Set(add)]) await this.discord.validateRewardRole(target, roleId);
    await assertRoleGrants(this.discord, target.guildId, state.memberId, [...new Set(add)]);
    await this.discord.setRoles(target, state.memberId, [...new Set(add)], remove);
  }

  private async loadRule(target: VanityTarget): Promise<VanityRule> {
    return (
      (await this.store.rule(target)) ?? {
        ...target,
        pattern: null,
        strictMatching: false,
        offlineGraceHours: 12,
        vanityRoleIds: [],
        vanityChannelId: null,
        vanityMessage: "",
        tagRoleIds: [],
        tagChannelId: null,
        tagMessage: "",
        updatedAt: new Date(0),
      }
    );
  }

  private async loadState(target: VanityTarget, memberId: string): Promise<VanityRewardState> {
    return (
      (await this.store.state(target, memberId)) ?? {
        ...target,
        memberId,
        vanityMatched: false,
        tagMatched: false,
        matchedAt: null,
        offlineAt: null,
        removeAfter: null,
        updatedAt: new Date(0),
      }
    );
  }
}

export function matchesVanity(status: string, pattern: string, strict: boolean): boolean {
  if (strict) {
    return status === pattern;
  }
  return normalizeLoose(status).includes(normalizeLoose(pattern));
}

export function registerVanityJobs(
  coordinator: JobCoordinator,
  service: VanityRewardService,
): void {
  coordinator.register("vanity.thank-you", async (job: ScheduledJob) => {
    const parsed = parseJobPayload(job.payload);
    await service.sendThankYou(parsed.target, parsed.memberId, "vanity");
  });
  coordinator.register("vanity.offline-expiry", async (job: ScheduledJob) => {
    const parsed = parseJobPayload(job.payload);
    await service.expireOffline(parsed.target, parsed.memberId);
  });
}

function normalizeLoose(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/https?:\/\/(?:www\.)?discord\.gg\//giu, "")
    .replace(/(?:discord\.)?gg\//giu, "")
    .replace(/[^a-z0-9]/giu, "");
}

function parseJobPayload(payload: JsonObject): { target: VanityTarget; memberId: string } {
  if (
    typeof payload["botId"] !== "string" ||
    typeof payload["guildId"] !== "string" ||
    typeof payload["memberId"] !== "string"
  ) {
    throw new Error("Vanity job payload is invalid.");
  }
  return {
    target: { botId: payload["botId"], guildId: payload["guildId"] },
    memberId: payload["memberId"],
  };
}

function targetKey(target: VanityTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function cloneRule(rule: VanityRule): VanityRule {
  return {
    ...rule,
    vanityRoleIds: [...rule.vanityRoleIds],
    tagRoleIds: [...rule.tagRoleIds],
    updatedAt: new Date(rule.updatedAt),
  };
}

function cloneState(state: VanityRewardState): VanityRewardState {
  return {
    ...state,
    matchedAt: state.matchedAt ? new Date(state.matchedAt) : null,
    offlineAt: state.offlineAt ? new Date(state.offlineAt) : null,
    removeAfter: state.removeAfter ? new Date(state.removeAfter) : null,
    updatedAt: new Date(state.updatedAt),
  };
}
