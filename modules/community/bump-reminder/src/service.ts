import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface BumpTarget {
  botId: string;
  guildId: string;
}

export interface BumpConfiguration {
  enabled: boolean;
  channelId: string | null;
  pingRoleId: string | null;
  autoLock: boolean;
  autoClean: boolean;
  thankYouScript: string;
  reminderScript: string;
}

export const DEFAULT_BUMP_CONFIGURATION: BumpConfiguration = {
  enabled: false,
  channelId: null,
  pingRoleId: null,
  autoLock: false,
  autoClean: false,
  thankYouScript: "Thanks, {user}! The next bump is available at {bump.next}.",
  reminderScript: "It is time to bump the server{role.mention}.",
};

export interface BumpState {
  botId: string;
  guildId: string;
  lastBumperId: string | null;
  lastBumpedAt: Date | null;
  lastBumpChannelId: string | null;
  pendingJobId: string | null;
  pendingRunAt: Date | null;
  generation: number;
}

export interface BumpCount {
  memberId: string;
  count: number;
}

export interface BumpStore {
  state(target: BumpTarget): Promise<BumpState | undefined>;
  saveState(state: BumpState): Promise<void>;
  addBump(target: BumpTarget, memberId: string): Promise<number>;
  counts(target: BumpTarget, limit: number): Promise<readonly BumpCount[]>;
}

export interface BumpConfigurationAdapter {
  read(target: BumpTarget): Promise<BumpConfiguration>;
}

export interface BumpProvider {
  applicationId: string;
  interactionCommand: string;
  waitMilliseconds: number;
  name: string;
}

export const DEFAULT_BUMP_PROVIDERS: readonly BumpProvider[] = [
  {
    name: "DISBOARD",
    applicationId: "302050872383242240",
    interactionCommand: "bump",
    waitMilliseconds: 2 * 60 * 60_000,
  },
];

export interface BumpMessageEvent {
  applicationId: string;
  interactionCommand: string;
  interactionUserId: string | null;
  channelId: string;
  success: boolean;
  occurredAt?: Date;
}

export interface BumpMatch {
  provider: BumpProvider;
  bumperId: string;
  channelId: string;
  occurredAt: Date;
}

export interface BumpMatcherAdapter {
  match(event: BumpMessageEvent): BumpMatch | null;
}

export interface BumpSchedulerAdapter {
  schedule(jobId: string, runAt: Date, generation: number, target: BumpTarget): Promise<void>;
}

export interface BumpDiscordAdapter {
  sendThankYou(
    target: BumpTarget,
    channelId: string,
    script: string,
    variables: Readonly<Record<string, string>>,
  ): Promise<void>;
  sendReminder(
    target: BumpTarget,
    channelId: string,
    script: string,
    variables: Readonly<Record<string, string>>,
  ): Promise<void>;
  setChannelLocked(target: BumpTarget, channelId: string, locked: boolean): Promise<void>;
  cleanOtherMessages(
    target: BumpTarget,
    channelId: string,
    keepApplicationId: string,
  ): Promise<void>;
}

export class MetadataBumpMatcher implements BumpMatcherAdapter {
  private readonly providers: readonly BumpProvider[];

  constructor(providers: readonly BumpProvider[] = DEFAULT_BUMP_PROVIDERS) {
    this.providers = providers;
  }

  match(event: BumpMessageEvent): BumpMatch | null {
    if (!event.success || !event.interactionUserId) {
      return null;
    }
    const provider = this.providers.find(
      (candidate) =>
        candidate.applicationId === event.applicationId &&
        candidate.interactionCommand === event.interactionCommand,
    );
    return provider
      ? {
          provider,
          bumperId: event.interactionUserId,
          channelId: event.channelId,
          occurredAt: event.occurredAt ?? new Date(),
        }
      : null;
  }
}

export class MemoryBumpStore implements BumpStore {
  private readonly states = new Map<string, BumpState>();
  private readonly memberCounts = new Map<string, number>();

  async state(target: BumpTarget): Promise<BumpState | undefined> {
    const state = this.states.get(targetKey(target));
    return state ? cloneState(state) : undefined;
  }

  async saveState(state: BumpState): Promise<void> {
    this.states.set(targetKey(state), cloneState(state));
  }

  async addBump(target: BumpTarget, memberId: string): Promise<number> {
    const key = `${targetKey(target)}:${memberId}`;
    const next = (this.memberCounts.get(key) ?? 0) + 1;
    this.memberCounts.set(key, next);
    return next;
  }

  async counts(target: BumpTarget, limit: number): Promise<readonly BumpCount[]> {
    const prefix = `${targetKey(target)}:`;
    return [...this.memberCounts.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, count]) => ({ memberId: key.slice(prefix.length), count }))
      .sort(
        (left, right) => right.count - left.count || left.memberId.localeCompare(right.memberId),
      )
      .slice(0, Math.max(0, limit));
  }
}

export class BumpReminderService {
  private readonly store: BumpStore;
  private readonly configuration: BumpConfigurationAdapter;
  private readonly matcher: BumpMatcherAdapter;
  private readonly scheduler: BumpSchedulerAdapter;
  private readonly discord: BumpDiscordAdapter;

  constructor(
    store: BumpStore,
    configuration: BumpConfigurationAdapter,
    matcher: BumpMatcherAdapter,
    scheduler: BumpSchedulerAdapter,
    discord: BumpDiscordAdapter,
  ) {
    this.store = store;
    this.configuration = configuration;
    this.matcher = matcher;
    this.scheduler = scheduler;
    this.discord = discord;
  }

  async handleSuccessMessage(
    target: BumpTarget,
    event: BumpMessageEvent,
  ): Promise<BumpState | undefined> {
    const config = await this.configuration.read(target);
    if (!config.enabled) {
      return undefined;
    }
    const match = this.matcher.match(event);
    if (!match) {
      return undefined;
    }
    const previous = (await this.store.state(target)) ?? defaultState(target);
    const generation = previous.generation + 1;
    const jobId = `${target.botId}:${target.guildId}:bump-reminder`;
    const runAt = new Date(match.occurredAt.getTime() + match.provider.waitMilliseconds);
    const state: BumpState = {
      ...previous,
      lastBumperId: match.bumperId,
      lastBumpedAt: new Date(match.occurredAt),
      lastBumpChannelId: match.channelId,
      pendingJobId: jobId,
      pendingRunAt: runAt,
      generation,
    };
    await this.store.saveState(state);
    await this.store.addBump(target, match.bumperId);
    await this.scheduler.schedule(jobId, runAt, generation, target);
    const destination = config.channelId ?? match.channelId;
    const count = (await this.store.counts(target, 10_000)).find(
      (entry) => entry.memberId === match.bumperId,
    )?.count;
    await this.discord.sendThankYou(target, destination, config.thankYouScript, {
      user: match.bumperId,
      "bump.next": runAt.toISOString(),
      "bump.count": String(count ?? 1),
    });
    if (config.autoLock) {
      await this.discord.setChannelLocked(target, match.channelId, true);
    }
    if (config.autoClean) {
      await this.discord.cleanOtherMessages(target, match.channelId, match.provider.applicationId);
    }
    return cloneState(state);
  }

  async fireReminder(target: BumpTarget, generation: number): Promise<boolean> {
    const state = await this.store.state(target);
    if (!state?.pendingJobId || !state.pendingRunAt || state.generation !== generation) {
      return false;
    }
    const config = await this.configuration.read(target);
    const channelId = config.channelId ?? state.lastBumpChannelId;
    if (!channelId) {
      throw new Error("The bump destination channel is no longer known.");
    }
    await this.discord.sendReminder(target, channelId, config.reminderScript, {
      user: state.lastBumperId ?? "",
      "bump.next": state.pendingRunAt.toISOString(),
    });
    if (config.autoLock && state.lastBumpChannelId) {
      await this.discord.setChannelLocked(target, state.lastBumpChannelId, false);
    }
    state.pendingJobId = null;
    state.pendingRunAt = null;
    await this.store.saveState(state);
    return true;
  }

  async state(target: BumpTarget): Promise<BumpState> {
    return cloneState((await this.store.state(target)) ?? defaultState(target));
  }

  async leaderboard(target: BumpTarget, limit = 10): Promise<readonly BumpCount[]> {
    return this.store.counts(target, Math.min(100, Math.max(1, limit)));
  }
}

export function registerBumpReminderJobs(
  coordinator: JobCoordinator,
  service: BumpReminderService,
): void {
  coordinator.register("bump-reminder.remind", async (job: ScheduledJob) => {
    const { target, generation } = parseJobPayload(job.payload);
    await service.fireReminder(target, generation);
  });
}

function defaultState(target: BumpTarget): BumpState {
  return {
    ...target,
    lastBumperId: null,
    lastBumpedAt: null,
    lastBumpChannelId: null,
    pendingJobId: null,
    pendingRunAt: null,
    generation: 0,
  };
}

function parseJobPayload(payload: JsonObject): { target: BumpTarget; generation: number } {
  const botId = payload["botId"];
  const guildId = payload["guildId"];
  const generation = payload["generation"];
  if (typeof botId !== "string" || typeof guildId !== "string" || typeof generation !== "number") {
    throw new Error("Bump reminder job payload is invalid.");
  }
  return { target: { botId, guildId }, generation };
}

function targetKey(target: BumpTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function cloneState(state: BumpState): BumpState {
  return {
    ...state,
    lastBumpedAt: state.lastBumpedAt ? new Date(state.lastBumpedAt) : null,
    pendingRunAt: state.pendingRunAt ? new Date(state.pendingRunAt) : null,
  };
}
