import { and, eq, inArray } from "drizzle-orm";

import type { FakePermissionGrant, FakePermissionStore } from "@openbotia/core";
import { isFakePermissionKey, normalizePermissionKey } from "@openbotia/core";

import type { OpenBotiaDatabase } from "./database.js";
import { fakePermissionGrants } from "./schema.js";

export class PostgresFakePermissionStore implements FakePermissionStore {
  private readonly db: OpenBotiaDatabase;

  constructor(db: OpenBotiaDatabase) {
    this.db = db;
  }

  async list(
    botId: string,
    guildId: string,
    roleIds?: readonly string[],
  ): Promise<readonly FakePermissionGrant[]> {
    const conditions = [
      eq(fakePermissionGrants.botId, botId),
      eq(fakePermissionGrants.guildId, BigInt(guildId)),
    ];
    if (roleIds) {
      if (roleIds.length === 0) {
        return [];
      }
      conditions.push(
        inArray(
          fakePermissionGrants.roleId,
          roleIds.map((roleId) => BigInt(roleId)),
        ),
      );
    }
    const rows = await this.db
      .select()
      .from(fakePermissionGrants)
      .where(and(...conditions));
    return rows.map((row) => ({
      botId: row.botId,
      guildId: row.guildId.toString(),
      roleId: row.roleId.toString(),
      key: row.permissionKey,
      grantedBy: row.grantedBy,
      grantedAt: row.grantedAt.toISOString(),
    }));
  }

  async grant(grant: FakePermissionGrant): Promise<void> {
    const key = normalizePermissionKey(grant.key);
    if (!isFakePermissionKey(key)) {
      throw new Error(`"${grant.key}" is not a fake-permission key.`);
    }
    await this.db
      .insert(fakePermissionGrants)
      .values({
        botId: grant.botId,
        guildId: BigInt(grant.guildId),
        roleId: BigInt(grant.roleId),
        permissionKey: key,
        grantedBy: grant.grantedBy,
        grantedAt: new Date(grant.grantedAt),
      })
      .onConflictDoNothing();
  }

  async revoke(botId: string, guildId: string, roleId: string, key?: string): Promise<number> {
    const result = await this.db
      .delete(fakePermissionGrants)
      .where(
        and(
          eq(fakePermissionGrants.botId, botId),
          eq(fakePermissionGrants.guildId, BigInt(guildId)),
          eq(fakePermissionGrants.roleId, BigInt(roleId)),
          ...(key ? [eq(fakePermissionGrants.permissionKey, normalizePermissionKey(key))] : []),
        ),
      )
      .returning({ roleId: fakePermissionGrants.roleId });
    return result.length;
  }
}
