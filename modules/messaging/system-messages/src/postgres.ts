import type { SystemMessageConfiguration, SystemMessageRepository } from "./service.js";

export interface SystemMessageExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

export class PostgresSystemMessageRepository implements SystemMessageRepository {
  private readonly executor: SystemMessageExecutor;

  constructor(executor: SystemMessageExecutor) {
    this.executor = executor;
  }

  async get(botId: string, guildId: string): Promise<SystemMessageConfiguration | undefined> {
    const result = await this.executor.query<{
      configuration: SystemMessageConfiguration;
    }>(
      `SELECT configuration FROM system_message_configuration
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint`,
      [botId, guildId],
    );
    return result.rows[0]?.configuration;
  }

  async save(configuration: SystemMessageConfiguration): Promise<void> {
    await this.executor.query(
      `INSERT INTO system_message_configuration (bot_id, guild_id, configuration)
       VALUES ($1::uuid, $2::bigint, $3::jsonb)
       ON CONFLICT (bot_id, guild_id)
       DO UPDATE SET configuration = EXCLUDED.configuration, updated_at = now()`,
      [configuration.botId, configuration.guildId, JSON.stringify(configuration)],
    );
  }
}
