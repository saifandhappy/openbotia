import type { AutomodConfiguration, AutomodRepository, AutomodViolation } from "./service.js";

export interface AutomodExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface ConfigurationRow extends Record<string, unknown> {
  configuration: AutomodConfiguration;
}

interface ViolationRow extends Record<string, unknown> {
  id: string;
  bot_id: string;
  guild_id: string;
  member_id: string;
  filter: AutomodViolation["filter"];
  excerpt: string;
  action: AutomodViolation["action"];
  created_at: Date;
  violation_count: string | number;
}

export class PostgresAutomodRepository implements AutomodRepository {
  private readonly executor: AutomodExecutor;

  constructor(executor: AutomodExecutor) {
    this.executor = executor;
  }

  async getConfiguration(
    botId: string,
    guildId: string,
  ): Promise<AutomodConfiguration | undefined> {
    const result = await this.executor.query<ConfigurationRow>(
      `SELECT configuration FROM automod_configuration
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint`,
      [botId, guildId],
    );
    return result.rows[0]?.configuration;
  }

  async saveConfiguration(configuration: AutomodConfiguration): Promise<void> {
    await this.executor.query(
      `INSERT INTO automod_configuration (bot_id, guild_id, configuration)
       VALUES ($1::uuid, $2::bigint, $3::jsonb)
       ON CONFLICT (bot_id, guild_id)
       DO UPDATE SET configuration = EXCLUDED.configuration, updated_at = now()`,
      [configuration.botId, configuration.guildId, JSON.stringify(configuration)],
    );
  }

  async recordViolation(
    input: Omit<AutomodViolation, "id" | "createdAt">,
    windowStart: Date,
  ): Promise<{ violation: AutomodViolation; count: number }> {
    const result = await this.executor.query<ViolationRow>(
      `WITH inserted AS (
         INSERT INTO automod_violations
           (bot_id, guild_id, member_id, filter, excerpt, action)
         VALUES ($1::uuid, $2::bigint, $3, $4, $5, $6)
         RETURNING *
       )
       SELECT inserted.*, (
         SELECT COUNT(*) FROM automod_violations
         WHERE bot_id = $1::uuid AND guild_id = $2::bigint
           AND member_id = $3 AND filter = $4 AND created_at >= $7
       ) + 1 AS violation_count
       FROM inserted`,
      [
        input.botId,
        input.guildId,
        input.memberId,
        input.filter,
        input.excerpt,
        input.action,
        windowStart,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("PostgreSQL did not return the automod violation.");
    return {
      violation: {
        id: row.id,
        botId: row.bot_id,
        guildId: String(row.guild_id),
        memberId: row.member_id,
        filter: row.filter,
        excerpt: row.excerpt,
        action: row.action,
        createdAt: new Date(row.created_at),
      },
      count: Number(row.violation_count),
    };
  }

  async updateViolationAction(
    violationId: string,
    action: AutomodViolation["action"],
  ): Promise<void> {
    await this.executor.query(`UPDATE automod_violations SET action = $2 WHERE id = $1::uuid`, [
      violationId,
      action,
    ]);
  }
}
