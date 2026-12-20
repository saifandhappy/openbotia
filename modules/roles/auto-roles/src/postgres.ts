import type { AutoRoleConfiguration, AutoRoleRepository, StickyRoleRecord } from "./service.js";

export interface AutoRoleExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

export class PostgresAutoRoleRepository implements AutoRoleRepository {
  private readonly executor: AutoRoleExecutor;

  constructor(executor: AutoRoleExecutor) {
    this.executor = executor;
  }

  async get(botId: string, guildId: string): Promise<AutoRoleConfiguration | undefined> {
    const result = await this.executor.query<{ configuration: AutoRoleConfiguration }>(
      `SELECT configuration FROM auto_role_configuration
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint`,
      [botId, guildId],
    );
    return result.rows[0]?.configuration;
  }

  async save(configuration: AutoRoleConfiguration): Promise<void> {
    await this.executor.query(
      `INSERT INTO auto_role_configuration (bot_id, guild_id, configuration)
       VALUES ($1::uuid, $2::bigint, $3::jsonb)
       ON CONFLICT (bot_id, guild_id)
       DO UPDATE SET configuration = EXCLUDED.configuration, updated_at = now()`,
      [configuration.botId, configuration.guildId, JSON.stringify(configuration)],
    );
  }

  async rememberMember(record: StickyRoleRecord): Promise<void> {
    await this.executor.query(
      `INSERT INTO auto_role_sticky
         (bot_id, guild_id, member_id, role_ids, expires_at)
       VALUES ($1::uuid, $2::bigint, $3, $4::jsonb, $5)
       ON CONFLICT (bot_id, guild_id, member_id)
       DO UPDATE SET role_ids = EXCLUDED.role_ids, expires_at = EXCLUDED.expires_at`,
      [
        record.botId,
        record.guildId,
        record.memberId,
        JSON.stringify(record.roleIds),
        record.expiresAt,
      ],
    );
  }

  async takeMember(
    botId: string,
    guildId: string,
    memberId: string,
    now: Date,
  ): Promise<readonly string[]> {
    const result = await this.executor.query<{ role_ids: string[] }>(
      `DELETE FROM auto_role_sticky
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND member_id = $3
         AND expires_at > $4
       RETURNING role_ids`,
      [botId, guildId, memberId, now],
    );
    if (result.rows[0]) return result.rows[0].role_ids;
    await this.executor.query(
      `DELETE FROM auto_role_sticky
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND member_id = $3`,
      [botId, guildId, memberId],
    );
    return [];
  }
}
