import { createHash } from "node:crypto";

export interface UsernamePolicy {
  policyReviewApproved: boolean;
  trackerEnabled: boolean;
  recordNameHistory: boolean;
  recordAvatarHistory: boolean;
  minimumDelayMs: number;
  maximumDelayMs: number;
}

export interface UsernamePreference {
  optedOut: boolean;
  historyOptedIn: boolean;
}

export interface UsernameChange {
  memberId: string;
  oldUsername: string;
  newUsername: string;
  changedAt: Date;
}

export interface VanityChange {
  botId: string;
  guildId: string;
  oldVanity: string;
  newVanity?: string;
  changedAt: Date;
}

export interface TrackerFilter {
  maximumLength?: number;
  contains?: string;
}

export interface DroppedValueJob {
  id: string;
  destinationKind: "username-channel" | "vanity-channel";
  value: string;
  runAt: Date;
}

export interface ObjectStorageAdapter {
  configured(): boolean;
  storeAvatar(memberId: string, bytes: Uint8Array): Promise<string>;
}

export function usernameTrackingAvailable(policy: UsernamePolicy): boolean {
  return (
    policy.policyReviewApproved &&
    (policy.trackerEnabled || policy.recordNameHistory || policy.recordAvatarHistory)
  );
}

export function canStoreUsername(policy: UsernamePolicy, preference: UsernamePreference): boolean {
  return (
    usernameTrackingAvailable(policy) &&
    policy.recordNameHistory &&
    preference.historyOptedIn &&
    !preference.optedOut
  );
}

export function canStoreAvatar(
  policy: UsernamePolicy,
  preference: UsernamePreference,
  storage: ObjectStorageAdapter | undefined,
): boolean {
  return (
    usernameTrackingAvailable(policy) &&
    policy.recordAvatarHistory &&
    preference.historyOptedIn &&
    !preference.optedOut &&
    storage?.configured() === true
  );
}

export function delayedDroppedUsername(
  change: UsernameChange,
  channelId: string,
  filter: TrackerFilter,
  policy: UsernamePolicy,
): DroppedValueJob | undefined {
  if (!usernameTrackingAvailable(policy) || !policy.trackerEnabled) {
    return undefined;
  }
  if (!matchesTrackerFilter(change.oldUsername, filter)) {
    return undefined;
  }
  const hash = createHash("sha256")
    .update(`${channelId}:${change.oldUsername}:${change.changedAt.toISOString()}`)
    .digest()
    .readUInt32BE(0);
  const span = Math.max(0, policy.maximumDelayMs - policy.minimumDelayMs);
  const delay = policy.minimumDelayMs + (span === 0 ? 0 : hash % (span + 1));
  return {
    id: `name:${channelId}:${hash.toString(16)}`,
    destinationKind: "username-channel",
    value: change.oldUsername,
    runAt: new Date(change.changedAt.getTime() + delay),
  };
}

export function delayedDroppedVanity(
  change: VanityChange,
  channelId: string,
  filter: TrackerFilter,
  policy: UsernamePolicy,
): DroppedValueJob | undefined {
  if (!usernameTrackingAvailable(policy) || !policy.trackerEnabled) {
    return undefined;
  }
  if (!matchesTrackerFilter(change.oldVanity, filter)) {
    return undefined;
  }
  const hash = createHash("sha256")
    .update(`${channelId}:${change.oldVanity}:${change.changedAt.toISOString()}`)
    .digest()
    .readUInt32BE(0);
  const span = Math.max(0, policy.maximumDelayMs - policy.minimumDelayMs);
  const delay = policy.minimumDelayMs + (span === 0 ? 0 : hash % (span + 1));
  return {
    id: `vanity:${channelId}:${hash.toString(16)}`,
    destinationKind: "vanity-channel",
    value: change.oldVanity,
    runAt: new Date(change.changedAt.getTime() + delay),
  };
}

export function trackerAnnouncement(job: DroppedValueJob): Readonly<Record<string, string>> {
  return {
    kind: job.destinationKind,
    value: job.value,
  };
}

export function applyUsernameOptout(
  preference: UsernamePreference,
  storedRows: readonly { memberId: string; value: string }[],
  memberId: string,
): {
  preference: UsernamePreference;
  retainedRows: readonly { memberId: string; value: string }[];
} {
  return {
    preference: { ...preference, optedOut: true, historyOptedIn: false },
    retainedRows: storedRows.filter((row) => row.memberId !== memberId),
  };
}

export class TrackerChannelLimiter {
  private readonly nextPost = new Map<string, number>();
  private readonly intervalMs: number;

  constructor(intervalMs = 15_000) {
    this.intervalMs = intervalMs;
  }

  allow(channelId: string, nowMs: number): boolean {
    const allowedAt = this.nextPost.get(channelId) ?? 0;
    if (nowMs < allowedAt) {
      return false;
    }
    this.nextPost.set(channelId, nowMs + this.intervalMs);
    return true;
  }
}

function matchesTrackerFilter(value: string, filter: TrackerFilter): boolean {
  if (filter.maximumLength !== undefined && value.length > filter.maximumLength) {
    return false;
  }
  return (
    filter.contains === undefined ||
    value.toLocaleLowerCase().includes(filter.contains.toLocaleLowerCase())
  );
}
