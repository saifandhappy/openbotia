import type {
  FakePermissionGrant,
  FakePermissionKey,
  FakePermissionRepository,
} from "./service.js";

export interface FakePermissionExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface GrantRow extends Record<string, unknown> {
  bot_id: string;
  guild_id: string;
  role_id: string;
  permission_key: FakePermissionKey;
  granted_by: string;
  granted_at: Date;
}

export class PostgresFakePermissionRepository implements FakePermissionRepository {
  private readonly executor: FakePermissionExecutor;

  constructor(executor: FakePermissionExecutor) {
    this.executor = executor;
  }

  async list(
    botId: string,
    guildId: string,
    roleId?: string,
  ): Promise<readonly FakePermissionGrant[]> {
    const result = await this.executor.query<GrantRow>(
      `SELECT bot_id, guild_id, role_id, permission_key, granted_by, granted_at
       FROM fake_permission_grants
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint
         AND ($3::bigint IS NULL OR role_id = $3::bigint)
       ORDER BY role_id, permission_key`,
      [botId, guildId, roleId ?? null],
    );
    return result.rows.map((row) => ({
      botId: row.bot_id,
      guildId: String(row.guild_id),
      roleId: String(row.role_id),
      permission: row.permission_key,
      grantedBy: row.granted_by,
      grantedAt: new Date(row.granted_at),
    }));
  }

  async grant(grant: FakePermissionGrant): Promise<void> {
    await this.executor.query(
      `INSERT INTO fake_permission_grants
         (bot_id, guild_id, role_id, permission_key, granted_by, granted_at)
       VALUES ($1::uuid, $2::bigint, $3, $4, $5, $6)
       ON CONFLICT (bot_id, guild_id, role_id, permission_key) DO NOTHING`,
      [
        grant.botId,
        grant.guildId,
        grant.roleId,
        grant.permission,
        grant.grantedBy,
        grant.grantedAt,
      ],
    );
  }

  async revoke(
    botId: string,
    guildId: string,
    roleId: string,
    permission: FakePermissionKey,
  ): Promise<void> {
    await this.executor.query(
      `DELETE FROM fake_permission_grants
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint
         AND role_id = $3 AND permission_key = $4`,
      [botId, guildId, roleId, permission],
    );
  }

  async reset(botId: string, guildId: string): Promise<void> {
    await this.executor.query(
      `DELETE FROM fake_permission_grants
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint`,
      [botId, guildId],
    );
  }

  async removeRole(botId: string, guildId: string, roleId: string): Promise<void> {
    await this.executor.query(
      `DELETE FROM fake_permission_grants
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND role_id = $3`,
      [botId, guildId, roleId],
    );
  }
}
