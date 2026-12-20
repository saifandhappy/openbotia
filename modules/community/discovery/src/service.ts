import { assertSameTenant, tenantKey } from "@openbotia/ai";
import type { AiTenantIdentity } from "@openbotia/ai";

import { discoveryListingDraftSchema, moderateDiscoveryDraft } from "./moderation.js";
import type { DiscoveryListingDraft } from "./moderation.js";

export type DiscoveryListingState =
  "pending_review" | "approved" | "rejected" | "hidden" | "removed";

export type DiscoveryReportReason =
  "illegal" | "sexual" | "hate_or_harassment" | "scam" | "misleading" | "impersonation" | "other";

export interface DiscoveryListing extends Omit<
  DiscoveryListingDraft,
  "memberCount" | "serverAgeDays"
> {
  readonly id: string;
  readonly tenant: AiTenantIdentity;
  readonly state: DiscoveryListingState;
  readonly memberCount: number;
  readonly serverAgeDays: number;
  readonly moderationReasons: readonly string[];
  readonly lastBumpedAt?: string;
  readonly featuredUntil?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly views: number;
  readonly joins: number;
}

export interface DiscoveryListingStore {
  put(listing: DiscoveryListing): Promise<void>;
  get(tenant: AiTenantIdentity): Promise<DiscoveryListing | undefined>;
  all(): Promise<readonly DiscoveryListing[]>;
}

export class MemoryDiscoveryListingStore implements DiscoveryListingStore {
  private readonly listings = new Map<string, DiscoveryListing>();

  async put(listing: DiscoveryListing): Promise<void> {
    this.listings.set(this.key(listing.tenant), structuredClone(listing));
  }

  async get(tenant: AiTenantIdentity): Promise<DiscoveryListing | undefined> {
    const listing = this.listings.get(this.key(tenant));
    return listing === undefined ? undefined : structuredClone(listing);
  }

  async all(): Promise<readonly DiscoveryListing[]> {
    return [...this.listings.values()].map((listing) => structuredClone(listing));
  }

  private key(tenant: AiTenantIdentity): string {
    return tenantKey({
      botId: tenant.botId,
      ...(tenant.guildId === undefined ? {} : { guildId: tenant.guildId }),
    });
  }
}

export interface DiscoveryInviteChecker {
  check(listing: DiscoveryListing): Promise<boolean>;
  repair(listing: DiscoveryListing): Promise<string | undefined>;
}

export interface DiscoveryBumpActor {
  readonly id: string;
  readonly isMember: boolean;
  readonly accountAgeDays: number;
}

export interface DiscoveryReport {
  readonly tenant: AiTenantIdentity;
  readonly listingId: string;
  readonly reporterId: string;
  readonly reason: DiscoveryReportReason;
  readonly details?: string;
  readonly createdAt: string;
}

export class DiscoveryPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DiscoveryPolicyError";
  }
}

export interface DiscoveryServiceOptions {
  readonly enabled?: boolean;
  readonly reviewQueue?: boolean;
  readonly reportHideThreshold?: number;
  readonly minimumMembers?: number;
  readonly minimumServerAgeDays?: number;
  readonly bumpCooldownMs?: number;
  readonly minimumBumpAccountAgeDays?: number;
  readonly now?: () => Date;
  readonly store?: DiscoveryListingStore;
  readonly inviteChecker?: DiscoveryInviteChecker;
}

export class DiscoveryService {
  private readonly enabled: boolean;
  private readonly reviewQueue: boolean;
  private readonly reportHideThreshold: number;
  private readonly minimumMembers: number;
  private readonly minimumServerAgeDays: number;
  private readonly bumpCooldownMs: number;
  private readonly minimumBumpAccountAgeDays: number;
  private readonly now: () => Date;
  private readonly store: DiscoveryListingStore;
  private readonly inviteChecker: DiscoveryInviteChecker | undefined;
  private readonly reports = new Map<string, Map<string, DiscoveryReport>>();
  private readonly lastUserBump = new Map<string, number>();

  constructor(options: DiscoveryServiceOptions = {}) {
    this.enabled = options.enabled ?? false;
    this.reviewQueue = options.reviewQueue ?? true;
    this.reportHideThreshold = options.reportHideThreshold ?? 3;
    this.minimumMembers = options.minimumMembers ?? 20;
    this.minimumServerAgeDays = options.minimumServerAgeDays ?? 30;
    this.bumpCooldownMs = options.bumpCooldownMs ?? 2 * 60 * 60 * 1_000;
    this.minimumBumpAccountAgeDays = options.minimumBumpAccountAgeDays ?? 30;
    this.now = options.now ?? (() => new Date());
    this.store = options.store ?? new MemoryDiscoveryListingStore();
    this.inviteChecker = options.inviteChecker;
  }

  async create(tenant: AiTenantIdentity, input: unknown): Promise<DiscoveryListing> {
    this.requireEnabled();
    if (await this.store.get(tenant)) {
      throw new DiscoveryPolicyError(
        "This server already has a listing. Use the edit flow so review state is reset.",
      );
    }
    const parsed = discoveryListingDraftSchema.safeParse(input);
    if (!parsed.success) {
      throw new DiscoveryPolicyError(
        `Invalid discovery listing: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`,
      );
    }
    return this.saveDraft(tenant, parsed.data, undefined);
  }

  async edit(tenant: AiTenantIdentity, input: unknown): Promise<DiscoveryListing> {
    this.requireEnabled();
    const existing = await this.requireListing(tenant);
    const parsed = discoveryListingDraftSchema.safeParse(input);
    if (!parsed.success) {
      throw new DiscoveryPolicyError("The edited listing is invalid.");
    }
    return this.saveDraft(tenant, parsed.data, existing);
  }

  async review(
    tenant: AiTenantIdentity,
    moderatorId: string,
    action: "approve" | "reject",
    reason: string,
  ): Promise<DiscoveryListing> {
    this.requireEnabled();
    const listing = await this.requireListing(tenant);
    const timestamp = this.now().toISOString();
    const updated: DiscoveryListing = {
      ...listing,
      state: action === "approve" ? "approved" : "rejected",
      moderationReasons: [
        ...listing.moderationReasons,
        `${action} by ${moderatorId} at ${timestamp}: ${reason}`,
      ],
      updatedAt: timestamp,
    };
    await this.store.put(updated);
    return updated;
  }

  async report(
    tenant: AiTenantIdentity,
    reporterId: string,
    reason: DiscoveryReportReason,
    details?: string,
  ): Promise<DiscoveryListing> {
    this.requireEnabled();
    const listing = await this.requireListing(tenant);
    const key = listing.id;
    const reports = this.reports.get(key) ?? new Map<string, DiscoveryReport>();
    if (reports.has(reporterId)) {
      throw new DiscoveryPolicyError("This member already reported the listing.");
    }
    reports.set(reporterId, {
      tenant: { ...tenant },
      listingId: listing.id,
      reporterId,
      reason,
      ...(details === undefined ? {} : { details }),
      createdAt: this.now().toISOString(),
    });
    this.reports.set(key, reports);
    if (reports.size >= this.reportHideThreshold && listing.state !== "removed") {
      const hidden: DiscoveryListing = {
        ...listing,
        state: "hidden",
        moderationReasons: [
          ...listing.moderationReasons,
          `Hidden after ${reports.size} distinct reports.`,
        ],
        updatedAt: this.now().toISOString(),
      };
      await this.store.put(hidden);
      return hidden;
    }
    return listing;
  }

  reportCount(tenant: AiTenantIdentity, listingId: string): number {
    if (!tenant.guildId) {
      return 0;
    }
    const reports = this.reports.get(listingId);
    return reports === undefined
      ? 0
      : [...reports.values()].filter((report) => report.tenant.botId === tenant.botId).length;
  }

  async remove(tenant: AiTenantIdentity): Promise<void> {
    this.requireEnabled();
    const listing = await this.requireListing(tenant);
    await this.store.put({
      ...listing,
      state: "removed",
      updatedAt: this.now().toISOString(),
    });
  }

  async bump(tenant: AiTenantIdentity, actor: DiscoveryBumpActor): Promise<DiscoveryListing> {
    this.requireEnabled();
    const listing = await this.requireListing(tenant);
    if (listing.state !== "approved") {
      throw new DiscoveryPolicyError("Only an approved listing can be bumped.");
    }
    if (!actor.isMember || actor.accountAgeDays < this.minimumBumpAccountAgeDays) {
      throw new DiscoveryPolicyError(
        `Bumps require a real member with an account at least ${this.minimumBumpAccountAgeDays} days old.`,
      );
    }
    const now = this.now().getTime();
    const userKey = `${tenant.botId}:${actor.id}`;
    const listingLastBump =
      listing.lastBumpedAt === undefined ? 0 : Date.parse(listing.lastBumpedAt);
    const userLastBump = this.lastUserBump.get(userKey) ?? 0;
    const nextAt = Math.max(listingLastBump, userLastBump) + this.bumpCooldownMs;
    if (nextAt > now) {
      throw new DiscoveryPolicyError(
        `The next bump is available at ${new Date(nextAt).toISOString()}.`,
      );
    }
    this.lastUserBump.set(userKey, now);
    const updated = {
      ...listing,
      lastBumpedAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };
    await this.store.put(updated);
    return updated;
  }

  async rank(): Promise<readonly DiscoveryListing[]> {
    this.requireEnabled();
    const now = this.now().getTime();
    return (await this.store.all())
      .filter((listing) => listing.state === "approved")
      .sort((left, right) => {
        const leftBump = this.bumpScore(left, now);
        const rightBump = this.bumpScore(right, now);
        if (leftBump.active !== rightBump.active) {
          return leftBump.active ? -1 : 1;
        }
        if (leftBump.hour !== rightBump.hour) {
          return rightBump.hour - leftBump.hour;
        }
        const leftHash = stableHash(`${left.id}:${leftBump.hour}`);
        const rightHash = stableHash(`${right.id}:${rightBump.hour}`);
        return leftHash - rightHash;
      });
  }

  async verifyInvite(tenant: AiTenantIdentity): Promise<DiscoveryListing> {
    this.requireEnabled();
    const listing = await this.requireListing(tenant);
    if (!this.inviteChecker) {
      throw new DiscoveryPolicyError("The discovery invite checker is not configured.");
    }
    if (await this.inviteChecker.check(listing)) {
      return listing;
    }
    const repaired = await this.inviteChecker.repair(listing);
    const updated: DiscoveryListing = {
      ...listing,
      ...(repaired === undefined ? {} : { inviteCode: repaired }),
      state: repaired === undefined ? "hidden" : listing.state,
      moderationReasons: [
        ...listing.moderationReasons,
        repaired === undefined
          ? "The listing invite is dead and could not be recreated."
          : "The listing invite was recreated after a failed check.",
      ],
      updatedAt: this.now().toISOString(),
    };
    await this.store.put(updated);
    return updated;
  }

  async recordView(tenant: AiTenantIdentity): Promise<void> {
    const listing = await this.requireListing(tenant);
    if (listing.state !== "approved") {
      throw new DiscoveryPolicyError("Views are recorded only for approved listings.");
    }
    await this.store.put({ ...listing, views: listing.views + 1 });
  }

  private async saveDraft(
    tenant: AiTenantIdentity,
    draft: DiscoveryListingDraft,
    existing: DiscoveryListing | undefined,
  ): Promise<DiscoveryListing> {
    if (existing) {
      assertSameTenant(tenant, existing.tenant);
    }
    const moderation = moderateDiscoveryDraft(
      draft,
      this.minimumMembers,
      this.minimumServerAgeDays,
    );
    const timestamp = this.now().toISOString();
    const state: DiscoveryListingState =
      existing || this.reviewQueue || !moderation.safe ? "pending_review" : "approved";
    const listing: DiscoveryListing = {
      ...draft,
      id: existing?.id ?? crypto.randomUUID(),
      tenant: { ...tenant },
      shortDescription: moderation.shortDescription,
      longDescription: moderation.longDescription,
      state,
      moderationReasons: moderation.reasons,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
      views: existing?.views ?? 0,
      joins: existing?.joins ?? 0,
      ...(existing?.lastBumpedAt === undefined ? {} : { lastBumpedAt: existing.lastBumpedAt }),
      ...(existing?.featuredUntil === undefined ? {} : { featuredUntil: existing.featuredUntil }),
    };
    await this.store.put(listing);
    return listing;
  }

  private async requireListing(tenant: AiTenantIdentity): Promise<DiscoveryListing> {
    const listing = await this.store.get(tenant);
    if (!listing) {
      throw new DiscoveryPolicyError("This server does not have a discovery listing.");
    }
    assertSameTenant(tenant, listing.tenant);
    return listing;
  }

  private bumpScore(
    listing: DiscoveryListing,
    now: number,
  ): { readonly active: boolean; readonly hour: number } {
    const timestamp = listing.lastBumpedAt === undefined ? 0 : Date.parse(listing.lastBumpedAt);
    return {
      active: timestamp > 0 && now - timestamp < 14 * 86_400_000,
      hour: Math.floor(timestamp / 3_600_000),
    };
  }

  private requireEnabled(): void {
    if (!this.enabled) {
      throw new DiscoveryPolicyError(
        "Discovery is disabled for this installation. No directory or listing command is available.",
      );
    }
  }
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
