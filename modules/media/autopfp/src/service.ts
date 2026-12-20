import { createHash } from "node:crypto";

export type AutoPfpTerms = "operator-library" | "official-api";
export type AutoPfpKind = "pfp" | "banner" | "both";

export interface AutoPfpImage {
  id: string;
  category: string;
  kind: Exclude<AutoPfpKind, "both">;
  objectKey: string;
  source: string;
  licenceNote: string;
  safeForGeneralAudience: boolean;
  hidden: boolean;
}

export interface AutoPfpLibrary {
  readonly descriptor: {
    name: string;
    kind: "image-library";
    terms: AutoPfpTerms;
    requirements: readonly string[];
  };
  configured(): boolean;
  images(category: string): Promise<readonly AutoPfpImage[]>;
}

export interface AutoPfpSafetyScanner {
  configured(): boolean;
  review(image: AutoPfpImage): Promise<{ allowed: boolean; reason?: string }>;
}

export interface AutoPfpFeed {
  id: string;
  channelId: string;
  category: string;
  kind: AutoPfpKind;
  intervalMs: number;
  recentIds: readonly string[];
  paused: boolean;
  pauseReason?: string;
}

export interface AutoPfpPolicy {
  legalReviewApproved: boolean;
  minimumIntervalMs: number;
  recentHistorySize: number;
}

export interface ImageReport {
  imageId: string;
  reporterId: string;
  reason: string;
  reportedAt: Date;
  hidden: boolean;
}
const MIN_INTERVAL_MS = 100_000;

export const DEFAULT_AUTOPFP_POLICY: AutoPfpPolicy = {
  legalReviewApproved: false,
  minimumIntervalMs: MIN_INTERVAL_MS,
  recentHistorySize: 50,
};

export function autopfpConfigured(
  library: AutoPfpLibrary | undefined,
  policy: AutoPfpPolicy,
): boolean {
  return library !== undefined && library.configured() && policy.legalReviewApproved;
}

export function validateImageRights(image: AutoPfpImage): AutoPfpImage {
  if (image.source.trim().length < 3 || image.licenceNote.trim().length < 3) {
    throw new Error("Every AutoPFP image needs a source and a licence note.");
  }
  if (!image.safeForGeneralAudience) {
    throw new Error("Unsafe or non-general-audience images cannot enter a feed.");
  }
  if (!image.objectKey || image.objectKey.startsWith("http")) {
    throw new Error("AutoPFP images must come from configured object storage.");
  }
  return { ...image };
}

export function selectAutoPfpImage(
  images: readonly AutoPfpImage[],
  recentIds: readonly string[],
  kind: AutoPfpKind,
  seed: string,
): { image: AutoPfpImage; nextRecentIds: readonly string[] } | undefined {
  const recent = new Set(recentIds);
  const valid = images
    .map(validateImageRights)
    .filter((image) => !image.hidden)
    .filter((image) => kind === "both" || image.kind === kind)
    .sort((a, b) => a.id.localeCompare(b.id));
  const available = valid.filter((image) => !recent.has(image.id));
  const pool = available.length > 0 ? available : valid;
  if (pool.length === 0) {
    return undefined;
  }
  const hash = createHash("sha256").update(seed).digest();
  const chosen = pool[hash.readUInt32BE(0) % pool.length]!;
  const nextRecentIds = [...recentIds, chosen.id].slice(-50);
  return { image: { ...chosen }, nextRecentIds };
}

export function spreadAutoPfpDelay(
  feedId: string,
  sequence: number,
  intervalMs: number,
  maximumFeeds: number,
): number {
  if (maximumFeeds < 1 || intervalMs < 1) {
    throw new Error("Spread inputs must be positive.");
  }
  const hash = createHash("sha256").update(`${feedId}:${sequence}`).digest().readUInt32BE(0);
  return hash % Math.min(intervalMs, Math.max(1, maximumFeeds * 250));
}

export function validateFeed(
  feed: AutoPfpFeed,
  allFeeds: readonly AutoPfpFeed[],
  policy: AutoPfpPolicy,
): void {
  if (feed.intervalMs < policy.minimumIntervalMs) {
    throw new Error(`AutoPFP feeds cannot run faster than ${policy.minimumIntervalMs} ms.`);
  }
  if (
    feed.category.toLocaleLowerCase() === "all" &&
    allFeeds.some(
      (candidate) =>
        candidate.id !== feed.id &&
        candidate.channelId !== feed.channelId &&
        candidate.category.toLocaleLowerCase() === "all",
    )
  ) {
    throw new Error("The all category may be used in only one channel per server.");
  }
}

export function reportAutoPfpImage(
  image: AutoPfpImage,
  report: Omit<ImageReport, "hidden">,
): { image: AutoPfpImage; report: ImageReport } {
  return {
    image: { ...validateImageRights(image), hidden: true },
    report: { ...report, hidden: true },
  };
}

export function pauseFeed(feed: AutoPfpFeed, reason: string): AutoPfpFeed {
  const updated: AutoPfpFeed = { ...feed, paused: true, pauseReason: reason };
  return updated;
}

export function resumeFeed(feed: AutoPfpFeed): AutoPfpFeed {
  const updated = { ...feed, paused: false };
  delete updated.pauseReason;
  return updated;
}
