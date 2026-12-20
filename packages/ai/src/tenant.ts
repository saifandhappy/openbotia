import { AiTenantBoundaryError } from "./errors.js";
import type { AiTenantIdentity } from "./types.js";

export function assertTenantIdentity(identity: AiTenantIdentity): void {
  if (
    identity.botId.trim().length === 0 ||
    (identity.guildId !== undefined && identity.guildId.trim().length === 0)
  ) {
    throw new TypeError("An AI tenant requires a bot identity and a non-empty server identity.");
  }
}

export function tenantKey(identity: AiTenantIdentity): string {
  assertTenantIdentity(identity);
  return [identity.botId, identity.guildId ?? "", identity.userId ?? ""].join(":");
}

export function assertSameTenant(
  expected: AiTenantIdentity,
  actual: AiTenantIdentity,
  compareUser = false,
): void {
  assertTenantIdentity(expected);
  assertTenantIdentity(actual);
  if (
    expected.botId !== actual.botId ||
    expected.guildId !== actual.guildId ||
    (compareUser && expected.userId !== actual.userId)
  ) {
    throw new AiTenantBoundaryError(expected, actual);
  }
}

export class TenantScopedMemory<T> {
  private readonly entries = new Map<string, T>();

  set(tenant: AiTenantIdentity, key: string, value: T): void {
    this.entries.set(this.key(tenant, key), structuredClone(value));
  }

  get(tenant: AiTenantIdentity, key: string): T | undefined {
    const value = this.entries.get(this.key(tenant, key));
    return value === undefined ? undefined : structuredClone(value);
  }

  delete(tenant: AiTenantIdentity, key: string): boolean {
    return this.entries.delete(this.key(tenant, key));
  }

  list(tenant: AiTenantIdentity): readonly T[] {
    const prefix = `${tenant.botId}:${tenant.guildId ?? ""}:`;
    return [...this.entries.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, value]) => structuredClone(value));
  }

  private key(tenant: AiTenantIdentity, key: string): string {
    assertTenantIdentity(tenant);
    return `${tenant.botId}:${tenant.guildId ?? ""}:${key}`;
  }
}
