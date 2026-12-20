export type LastFmPrivacy = "public" | "server" | "private";
export type LastFmPeriod = "7d" | "1m" | "3m" | "6m" | "1y" | "all";

export interface LastFmProvider {
  readonly descriptor: {
    name: string;
    kind: "music-metadata";
    terms: "official-api";
    requirements: readonly ["api_key"];
    rateLimitPerSecond: number;
    attribution: string;
  };
  configured(): boolean;
  recent(username: string, limit: number): Promise<readonly LastFmTrack[]>;
  top(
    username: string,
    kind: "artist" | "album" | "track",
    period: LastFmPeriod,
    limit: number,
  ): Promise<readonly LastFmTopItem[]>;
  nowPlaying(username: string): Promise<LastFmTrack | undefined>;
  itemPlays(username: string, kind: "artist" | "album" | "track", name: string): Promise<number>;
}

export interface LastFmTrack {
  name: string;
  artist: string;
  album?: string;
  imageUrl?: string;
  listenedAt?: Date;
  nowPlaying: boolean;
}

export interface LastFmTopItem {
  name: string;
  plays: number;
  imageUrl?: string;
}

export interface LastFmAccount {
  memberId: string;
  username: string;
  privacy: LastFmPrivacy;
  encryptedSessionKey?: Uint8Array;
  crownBanned: boolean;
}

export interface ArtistIndexRow {
  memberId: string;
  artist: string;
  plays: number;
  privacy: LastFmPrivacy;
}

export interface LastFmCrown {
  guildId: string;
  artist: string;
  memberId: string;
  plays: number;
}

export interface LastFmChartJob {
  memberId: string;
  size: number;
  items: readonly LastFmTopItem[];
}

export interface ChartQueueAdapter {
  enqueue(job: LastFmChartJob): Promise<{ jobId: string }>;
}

export interface EncryptionAdapter {
  encrypt(value: string): Promise<Uint8Array>;
  decrypt(value: Uint8Array): Promise<string>;
}

export function lastFmConfigured(provider: LastFmProvider | undefined): boolean {
  return provider !== undefined && provider.configured();
}

export class SlidingRateLimiter {
  private readonly calls: number[] = [];
  private readonly maxCalls: number;
  private readonly windowMs: number;

  constructor(maxCalls: number, windowMs = 1_000) {
    this.maxCalls = maxCalls;
    this.windowMs = windowMs;
  }

  consume(nowMs: number): { allowed: boolean; retryAfterMs: number } {
    while (this.calls[0] !== undefined && this.calls[0]! <= nowMs - this.windowMs) {
      this.calls.shift();
    }
    if (this.calls.length >= this.maxCalls) {
      return {
        allowed: false,
        retryAfterMs: this.calls[0]! + this.windowMs - nowMs,
      };
    }
    this.calls.push(nowMs);
    return { allowed: true, retryAfterMs: 0 };
  }
}

export class ResponseCache<T> {
  private readonly values = new Map<string, { expiresAt: number; value: T }>();

  get(key: string, nowMs: number): T | undefined {
    const current = this.values.get(key);
    if (!current || current.expiresAt <= nowMs) {
      if (current) {
        this.values.delete(key);
      }
      return undefined;
    }
    return structuredClone(current.value);
  }

  set(key: string, value: T, ttlMs: number, nowMs: number): void {
    this.values.set(key, { expiresAt: nowMs + ttlMs, value: structuredClone(value) });
  }

  clear(): void {
    this.values.clear();
  }
}

export function whoKnows(
  rows: readonly ArtistIndexRow[],
  artist: string,
  excludedMemberIds: ReadonlySet<string> = new Set(),
): readonly { memberId: string; plays: number }[] {
  return rows
    .filter(
      (row) =>
        row.artist.localeCompare(artist, undefined, { sensitivity: "accent" }) === 0 &&
        row.plays > 0 &&
        row.privacy !== "private" &&
        !excludedMemberIds.has(row.memberId),
    )
    .map((row) => ({ memberId: row.memberId, plays: row.plays }))
    .sort((a, b) => b.plays - a.plays || a.memberId.localeCompare(b.memberId));
}

export function reconcileCrowns(
  guildId: string,
  rows: readonly ArtistIndexRow[],
  threshold: number,
  excludedMemberIds: ReadonlySet<string> = new Set(),
): readonly LastFmCrown[] {
  const artists = [...new Set(rows.map((row) => row.artist))].sort((a, b) => a.localeCompare(b));
  const crowns: LastFmCrown[] = [];
  for (const artist of artists) {
    const ranking = whoKnows(rows, artist, excludedMemberIds);
    const leader = ranking[0];
    if (leader && leader.plays >= threshold) {
      crowns.push({
        guildId,
        artist,
        memberId: leader.memberId,
        plays: leader.plays,
      });
    }
  }
  return crowns;
}

export function renderNowPlaying(
  template: string,
  track: LastFmTrack,
  totals: { scrobbles: number; trackPlays: number; artistPlays: number },
): string {
  const variables: Readonly<Record<string, string | number | undefined>> = {
    track: track.name,
    artist: track.artist,
    album: track.album,
    scrobbles: totals.scrobbles,
    "track.plays": totals.trackPlays,
    "artist.plays": totals.artistPlays,
    "track.image": track.imageUrl,
  };
  return template.replace(/\{([a-z.]+)\}/g, (_match, key: string) => {
    const value = variables[key];
    return value === undefined ? "" : String(value);
  });
}

export function chartJob(
  memberId: string,
  requestedSize: number,
  items: readonly LastFmTopItem[],
  maxSize: number,
): LastFmChartJob {
  if (!Number.isInteger(requestedSize) || requestedSize < 1 || requestedSize > maxSize) {
    throw new Error(`Chart size must be between 1 and ${maxSize}.`);
  }
  return {
    memberId,
    size: requestedSize,
    items: items.slice(0, requestedSize * requestedSize).map((item) => cloneTopItem(item)),
  };
}

export function canViewAccount(
  viewerId: string,
  ownerId: string,
  sameGuild: boolean,
  privacy: LastFmPrivacy,
): boolean {
  if (viewerId === ownerId) {
    return true;
  }
  if (privacy === "public") {
    return true;
  }
  return privacy === "server" && sameGuild;
}

export async function unlinkLastFm(
  account: LastFmAccount,
  erase: (memberId: string) => Promise<void>,
): Promise<void> {
  await erase(account.memberId);
}

function cloneTopItem(item: LastFmTopItem): LastFmTopItem {
  const clone: LastFmTopItem = { name: item.name, plays: item.plays };
  if (item.imageUrl !== undefined) {
    clone.imageUrl = item.imageUrl;
  }
  return clone;
}
