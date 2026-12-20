import { AiQuotaExceededError, AiSpendCapExceededError } from "./errors.js";
import { tenantKey } from "./tenant.js";
import type {
  AiFeature,
  AiQuotaOptions,
  AiQuotaPolicy,
  AiTenantIdentity,
  AiUsage,
} from "./types.js";

interface Counter {
  requests: number;
  spendMicros: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface AiQuotaReservation {
  readonly id: string;
  readonly tenant: AiTenantIdentity;
  readonly feature: AiFeature;
  readonly counters: readonly string[];
  readonly estimatedCostMicros: number;
  readonly windowKey: string;
  readonly enforcesSpendCap: boolean;
  committed: boolean;
  released: boolean;
}

export interface AiUsageSnapshot {
  readonly requests: number;
  readonly spendMicros: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

export interface AiUsageLedger {
  reserve(
    tenant: AiTenantIdentity,
    feature: AiFeature,
    policy: AiQuotaPolicy,
    estimatedCostMicros: number,
    options?: AiQuotaOptions,
  ): Promise<AiQuotaReservation>;
  commit(reservation: AiQuotaReservation, usage: AiUsage): Promise<void>;
  release(reservation: AiQuotaReservation): Promise<void>;
  usageFor(tenant: AiTenantIdentity, feature: AiFeature): Promise<AiUsageSnapshot>;
}

export function utcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function nextUtcDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

export class MemoryAiUsageLedger implements AiUsageLedger {
  private readonly counters = new Map<string, Counter>();
  private readonly reservations = new Map<string, AiQuotaReservation>();
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async reserve(
    tenant: AiTenantIdentity,
    feature: AiFeature,
    policy: AiQuotaPolicy,
    estimatedCostMicros: number,
    options: AiQuotaOptions = {},
  ): Promise<AiQuotaReservation> {
    const now = this.now();
    const day = utcDayKey(now);
    const resetAt = nextUtcDay(now);
    const counterChecks: Array<{
      key: string;
      limit: number | undefined;
      scope: "user" | "guild" | "resource" | "instance";
    }> = [
      {
        key: `${day}:user:${tenantKey(tenant)}:${feature}`,
        limit: tenant.userId === undefined ? undefined : policy.perUserPerDay,
        scope: "user",
      },
      {
        key: `${day}:guild:${tenantKey(serverTenant(tenant))}:${feature}`,
        limit: tenant.guildId === undefined ? undefined : policy.perGuildPerDay,
        scope: "guild",
      },
      {
        key: `${day}:resource:${tenantKey(serverTenant(tenant))}:${feature}:${
          options.resourceId ?? "_"
        }`,
        limit: options.resourceId === undefined ? undefined : policy.perFeatureResourcePerDay,
        scope: "resource",
      },
      {
        key: `${day}:instance:requests`,
        limit: policy.sharedRequestsPerDay,
        scope: "instance",
      },
    ];

    for (const check of counterChecks) {
      if (check.limit === undefined) {
        continue;
      }
      const current = this.counter(check.key).requests;
      if (current + 1 > check.limit) {
        throw new AiQuotaExceededError(check.scope, check.limit, current, resetAt);
      }
    }

    const spendKey = `${day}:instance:spend`;
    if (policy.instanceSpendCapMicros !== undefined) {
      const projected = this.counter(spendKey).spendMicros + estimatedCostMicros;
      if (projected > policy.instanceSpendCapMicros) {
        throw new AiSpendCapExceededError(policy.instanceSpendCapMicros, projected, resetAt);
      }
    }

    const counters = counterChecks
      .filter((check) => check.limit !== undefined)
      .map((check) => check.key);
    if (policy.instanceSpendCapMicros !== undefined) {
      counters.push(spendKey);
    }
    counters.push(`${day}:tenant:${tenantKey(serverTenant(tenant))}:${feature}`);

    for (const key of counters) {
      const counter = this.counter(key);
      counter.requests += 1;
      if (key === spendKey) {
        counter.spendMicros += estimatedCostMicros;
      }
    }

    const reservation: AiQuotaReservation = {
      id: crypto.randomUUID(),
      tenant: { ...tenant },
      feature,
      counters,
      estimatedCostMicros,
      windowKey: day,
      enforcesSpendCap: policy.instanceSpendCapMicros !== undefined,
      committed: false,
      released: false,
    };
    this.reservations.set(reservation.id, reservation);
    return reservation;
  }

  async commit(reservation: AiQuotaReservation, usage: AiUsage): Promise<void> {
    const active = this.requireActive(reservation);
    const actualCost = usage.costMicros ?? active.estimatedCostMicros;
    if (active.enforcesSpendCap && actualCost > active.estimatedCostMicros) {
      throw new AiSpendCapExceededError(
        active.estimatedCostMicros,
        actualCost,
        nextUtcDay(new Date(`${active.windowKey}T00:00:00.000Z`)),
      );
    }

    for (const key of active.counters) {
      const counter = this.counter(key);
      counter.inputTokens += usage.inputTokens;
      counter.outputTokens += usage.outputTokens;
      counter.cacheReadTokens += usage.cacheReadTokens;
      counter.cacheWriteTokens += usage.cacheWriteTokens;
      if (key.endsWith(":instance:spend")) {
        counter.spendMicros += actualCost - active.estimatedCostMicros;
        counter.spendMicros = Math.max(0, counter.spendMicros);
      } else {
        counter.spendMicros += actualCost;
      }
    }
    active.committed = true;
    this.reservations.delete(active.id);
  }

  async release(reservation: AiQuotaReservation): Promise<void> {
    const active = this.reservations.get(reservation.id);
    if (!active || active.committed || active.released) {
      return;
    }
    for (const key of active.counters) {
      const counter = this.counter(key);
      counter.requests = Math.max(0, counter.requests - 1);
      if (key.endsWith(":instance:spend")) {
        counter.spendMicros = Math.max(0, counter.spendMicros - active.estimatedCostMicros);
      }
    }
    active.released = true;
    this.reservations.delete(active.id);
  }

  async usageFor(tenant: AiTenantIdentity, feature: AiFeature): Promise<AiUsageSnapshot> {
    const key = `${utcDayKey(this.now())}:tenant:${tenantKey(serverTenant(tenant))}:${feature}`;
    return { ...this.counter(key) };
  }

  private counter(key: string): Counter {
    const existing = this.counters.get(key);
    if (existing) {
      return existing;
    }
    const created: Counter = {
      requests: 0,
      spendMicros: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };
    this.counters.set(key, created);
    return created;
  }

  private requireActive(reservation: AiQuotaReservation): AiQuotaReservation {
    const active = this.reservations.get(reservation.id);
    if (!active || active.committed || active.released) {
      throw new Error(`AI quota reservation "${reservation.id}" is no longer active.`);
    }
    return active;
  }
}

function serverTenant(tenant: AiTenantIdentity): AiTenantIdentity {
  return tenant.guildId === undefined
    ? { botId: tenant.botId }
    : { botId: tenant.botId, guildId: tenant.guildId };
}
