import type { JsonValue } from "./json.js";

export interface EntitlementSubject {
  botId: string;
  guildId?: string;
  userId?: string;
}

export interface EntitlementTier {
  id: string;
  values: Readonly<Record<string, JsonValue>>;
}

export interface EntitlementCheck {
  allowed: boolean;
  tierId: string;
  value: JsonValue;
  current: number;
  limit?: number;
  remaining?: number;
  unlimited?: boolean;
  resetAt?: string;
}

export interface TierResolver {
  resolve(subject: EntitlementSubject): Promise<string> | string;
}

export interface EntitlementGrant {
  subject: EntitlementSubject;
  tierId: string;
  source: string;
  expiresAt?: string;
  createdAt: string;
}

export interface EntitlementGrantStore {
  resolve(subject: EntitlementSubject, now?: Date): Promise<EntitlementGrant | undefined>;
  grant(grant: EntitlementGrant): Promise<void>;
  revoke(subject: EntitlementSubject): Promise<number>;
}

export interface EntitlementServiceOptions {
  defaultTier: string;
  resolver?: TierResolver;
  grants?: EntitlementGrantStore;
  cacheTtlMs?: number;
  now?: () => Date;
}

interface CachedTier {
  tierId: string;
  expiresAt: number;
}

export class EntitlementService {
  private readonly tiers = new Map<string, EntitlementTier>();
  private readonly cache = new Map<string, CachedTier>();
  private readonly defaultTier: string;
  private readonly resolver: TierResolver | undefined;
  private readonly grants: EntitlementGrantStore | undefined;
  private readonly cacheTtlMs: number;
  private readonly now: () => Date;

  constructor(defaultTier: string, resolver?: TierResolver);
  constructor(options: EntitlementServiceOptions);
  constructor(defaultTierOrOptions: string | EntitlementServiceOptions, resolver?: TierResolver) {
    if (typeof defaultTierOrOptions === "string") {
      this.defaultTier = defaultTierOrOptions;
      this.resolver = resolver;
      this.grants = undefined;
      this.cacheTtlMs = 60_000;
      this.now = () => new Date();
      return;
    }
    this.defaultTier = defaultTierOrOptions.defaultTier;
    this.resolver = defaultTierOrOptions.resolver;
    this.grants = defaultTierOrOptions.grants;
    this.cacheTtlMs = defaultTierOrOptions.cacheTtlMs ?? 60_000;
    this.now = defaultTierOrOptions.now ?? (() => new Date());
  }

  register(tier: EntitlementTier): this {
    if (this.tiers.has(tier.id)) {
      throw new Error(`Entitlement tier "${tier.id}" is already registered.`);
    }
    this.tiers.set(tier.id, tier);
    return this;
  }

  async check(
    subject: EntitlementSubject,
    key: string,
    current = 0,
    options: { alwaysAllowed?: boolean } = {},
  ): Promise<EntitlementCheck> {
    const tierId = await this.resolveTier(subject);

    const tier = this.tiers.get(tierId) ?? this.tiers.get(this.defaultTier);
    if (!tier) {
      throw new Error(`Entitlement tier "${tierId}" is not registered.`);
    }
    const value = tier.values[key] ?? false;
    const unlimited = value === "unlimited";
    const limit =
      typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : undefined;
    const resetAt = dailyReset(this.now());

    return {
      allowed:
        options.alwaysAllowed === true ||
        (typeof value === "boolean"
          ? value
          : unlimited || (limit !== undefined && current < limit)),
      tierId: tier.id,
      value,
      current,
      ...(limit !== undefined ? { limit } : {}),
      ...(limit !== undefined ? { remaining: Math.max(0, limit - current) } : {}),
      ...(unlimited ? { unlimited: true } : {}),
      ...(limit !== undefined ? { resetAt } : {}),
    };
  }

  invalidate(subject?: EntitlementSubject): void {
    if (!subject) {
      this.cache.clear();
      return;
    }
    this.cache.delete(subjectKey(subject));
  }

  async grant(grant: EntitlementGrant): Promise<void> {
    if (!this.grants) {
      throw new Error("This entitlement service has no grant store.");
    }
    if (!this.tiers.has(grant.tierId)) {
      throw new Error(`Entitlement tier "${grant.tierId}" is not registered.`);
    }
    await this.grants.grant(grant);
    this.invalidate(grant.subject);
  }

  async revoke(subject: EntitlementSubject): Promise<number> {
    if (!this.grants) {
      throw new Error("This entitlement service has no grant store.");
    }
    const removed = await this.grants.revoke(subject);
    this.invalidate(subject);
    return removed;
  }

  private async resolveTier(subject: EntitlementSubject): Promise<string> {
    const key = subjectKey(subject);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now().getTime()) {
      return cached.tierId;
    }
    if (cached) {
      this.cache.delete(key);
    }

    const grant = await this.grants?.resolve(subject, this.now());
    const tierId =
      grant?.tierId ?? (this.resolver ? await this.resolver.resolve(subject) : this.defaultTier);
    this.cache.set(key, {
      tierId,
      expiresAt: Math.min(
        this.now().getTime() + this.cacheTtlMs,
        grant?.expiresAt ? Date.parse(grant.expiresAt) : Number.POSITIVE_INFINITY,
      ),
    });
    return tierId;
  }
}

export class EntitlementLimitError extends Error {
  readonly key: string;
  readonly check: EntitlementCheck;

  constructor(key: string, check: EntitlementCheck) {
    const limit = check.unlimited ? "unlimited" : String(check.limit ?? 0);
    super(`Entitlement "${key}" does not allow this action (${check.current}/${limit}).`);
    this.name = "EntitlementLimitError";
    this.key = key;
    this.check = check;
  }
}

export function pauseEntriesBeyondLimit<T>(
  entries: readonly T[],
  check: EntitlementCheck,
): Readonly<{ active: readonly T[]; paused: readonly T[] }> {
  if (check.unlimited || check.limit === undefined) {
    return { active: entries, paused: [] };
  }
  return {
    active: entries.slice(0, Math.max(0, check.limit)),
    paused: entries.slice(Math.max(0, check.limit)),
  };
}

export class MemoryEntitlementGrantStore implements EntitlementGrantStore {
  private readonly grants = new Map<string, EntitlementGrant>();

  async resolve(
    subject: EntitlementSubject,
    now = new Date(),
  ): Promise<EntitlementGrant | undefined> {
    const grant = this.grants.get(subjectKey(subject));
    if (!grant) {
      return undefined;
    }
    if (grant.expiresAt && Date.parse(grant.expiresAt) <= now.getTime()) {
      this.grants.delete(subjectKey(subject));
      return undefined;
    }
    return structuredClone(grant);
  }

  async grant(grant: EntitlementGrant): Promise<void> {
    this.grants.set(subjectKey(grant.subject), structuredClone(grant));
  }

  async revoke(subject: EntitlementSubject): Promise<number> {
    return this.grants.delete(subjectKey(subject)) ? 1 : 0;
  }
}

function subjectKey(subject: EntitlementSubject): string {
  return `${subject.botId}:${subject.guildId ?? ""}:${subject.userId ?? ""}`;
}

function dailyReset(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  ).toISOString();
}
