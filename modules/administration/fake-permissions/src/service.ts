import { FAKE_PERMISSION_KEYS, isDangerousPermission } from "@openbotia/core";

export { FAKE_PERMISSION_KEYS };

export type FakePermissionKey = (typeof FAKE_PERMISSION_KEYS)[number];

export interface FakePermissionGrant {
  botId: string;
  guildId: string;
  roleId: string;
  permission: FakePermissionKey;
  grantedBy: string;
  grantedAt: Date;
}

export interface FakePermissionRepository {
  list(botId: string, guildId: string, roleId?: string): Promise<readonly FakePermissionGrant[]>;
  grant(grant: FakePermissionGrant): Promise<void>;
  revoke(
    botId: string,
    guildId: string,
    roleId: string,
    permission: FakePermissionKey,
  ): Promise<void>;
  reset(botId: string, guildId: string): Promise<void>;
  removeRole(botId: string, guildId: string, roleId: string): Promise<void>;
}

export function normalizeFakePermission(value: string): FakePermissionKey {
  const normalized = value.trim().replace(/^`|`$/gu, "").toLocaleLowerCase();
  if (!(FAKE_PERMISSION_KEYS as readonly string[]).includes(normalized)) {
    throw new Error(`"${value}" is not a valid fake permission key.`);
  }
  return normalized as FakePermissionKey;
}

export function isDangerousFakePermission(permission: FakePermissionKey): boolean {
  return isDangerousPermission(permission);
}

export function splitFakePermissions(value: string): readonly FakePermissionKey[] {
  const parts = value
    .split(/[\s,]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new Error("At least one fake permission is required.");
  return [...new Set(parts.map(normalizeFakePermission))];
}

export function grantSatisfies(
  required: string,
  roleIds: readonly string[],
  grants: readonly FakePermissionGrant[],
): boolean {
  const permission = normalizeSafeOptional(
    required.toLocaleLowerCase() === "manage_server" ? "manage_guild" : required,
  );
  if (!permission) return false;
  return grants.some(
    (grant) =>
      roleIds.includes(grant.roleId) &&
      (grant.permission === permission || grant.permission === "administrator"),
  );
}

function normalizeSafeOptional(value: string): FakePermissionKey | undefined {
  const normalized = value.toLocaleLowerCase();
  return (FAKE_PERMISSION_KEYS as readonly string[]).includes(normalized)
    ? (normalized as FakePermissionKey)
    : undefined;
}

export class FakePermissionService {
  private readonly repository: FakePermissionRepository;
  private readonly maximumRoles: number;
  private readonly now: () => Date;

  constructor(
    repository: FakePermissionRepository,
    maximumRoles = 50,
    now: () => Date = () => new Date(),
  ) {
    this.repository = repository;
    this.maximumRoles = maximumRoles;
    this.now = now;
  }

  async grant(
    botId: string,
    guildId: string,
    roleId: string,
    permissionInputs: string,
    grantedBy: string,
    confirmedDangerous = false,
  ): Promise<readonly FakePermissionKey[]> {
    if (!/^\d+$/u.test(roleId)) throw new Error("A valid Discord role is required.");
    const permissions = splitFakePermissions(permissionInputs);
    if (permissions.some(isDangerousFakePermission) && !confirmedDangerous) {
      throw new Error(
        "This grant includes a dangerous permission; review and confirm it explicitly.",
      );
    }
    const existing = await this.repository.list(botId, guildId);
    const roleIds = new Set(existing.map((grant) => grant.roleId));
    if (!roleIds.has(roleId) && roleIds.size >= this.maximumRoles) {
      throw new Error(
        `This server may grant fake permissions to at most ${this.maximumRoles} roles.`,
      );
    }
    const existingForRole = new Set(
      existing.filter((grant) => grant.roleId === roleId).map((grant) => grant.permission),
    );
    for (const permission of permissions) {
      if (existingForRole.has(permission)) continue;
      await this.repository.grant({
        botId,
        guildId,
        roleId,
        permission,
        grantedBy,
        grantedAt: this.now(),
      });
    }
    return permissions;
  }

  async revoke(
    botId: string,
    guildId: string,
    roleId: string,
    permissionInputs: string,
  ): Promise<readonly FakePermissionKey[]> {
    const permissions = splitFakePermissions(permissionInputs);
    for (const permission of permissions) {
      await this.repository.revoke(botId, guildId, roleId, permission);
    }
    return permissions;
  }

  async list(botId: string, guildId: string, roleId?: string) {
    return this.repository.list(botId, guildId, roleId);
  }

  async reset(botId: string, guildId: string): Promise<void> {
    await this.repository.reset(botId, guildId);
  }

  async removeDeletedRole(botId: string, guildId: string, roleId: string): Promise<void> {
    await this.repository.removeRole(botId, guildId, roleId);
  }
}

export class MemoryFakePermissionRepository implements FakePermissionRepository {
  private readonly grants: FakePermissionGrant[] = [];

  async list(
    botId: string,
    guildId: string,
    roleId?: string,
  ): Promise<readonly FakePermissionGrant[]> {
    return structuredClone(
      this.grants.filter(
        (grant) =>
          grant.botId === botId &&
          grant.guildId === guildId &&
          (!roleId || grant.roleId === roleId),
      ),
    );
  }

  async grant(grant: FakePermissionGrant): Promise<void> {
    const found = this.grants.find(
      (item) =>
        item.botId === grant.botId &&
        item.guildId === grant.guildId &&
        item.roleId === grant.roleId &&
        item.permission === grant.permission,
    );
    if (!found) this.grants.push(structuredClone(grant));
  }

  async revoke(
    botId: string,
    guildId: string,
    roleId: string,
    permission: FakePermissionKey,
  ): Promise<void> {
    const index = this.grants.findIndex(
      (grant) =>
        grant.botId === botId &&
        grant.guildId === guildId &&
        grant.roleId === roleId &&
        grant.permission === permission,
    );
    if (index >= 0) this.grants.splice(index, 1);
  }

  async reset(botId: string, guildId: string): Promise<void> {
    for (let index = this.grants.length - 1; index >= 0; index -= 1) {
      const grant = this.grants[index];
      if (grant?.botId === botId && grant.guildId === guildId) this.grants.splice(index, 1);
    }
  }

  async removeRole(botId: string, guildId: string, roleId: string): Promise<void> {
    for (let index = this.grants.length - 1; index >= 0; index -= 1) {
      const grant = this.grants[index];
      if (grant?.botId === botId && grant.guildId === guildId && grant.roleId === roleId) {
        this.grants.splice(index, 1);
      }
    }
  }
}
