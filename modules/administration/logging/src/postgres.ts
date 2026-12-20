import type { LoggingConfiguration, LoggingRepository } from "./service.js";

export interface LoggingExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

export class PostgresLoggingRepository implements LoggingRepository {
  private readonly executor: LoggingExecutor;

  constructor(executor: LoggingExecutor) {
    this.executor = executor;
  }

  async get(botId: string, guildId: string): Promise<LoggingConfiguration | undefined> {
    const result = await this.executor.query<{ configuration: LoggingConfiguration }>(
      `SELECT configuration FROM logging_configuration
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint`,
      [botId, guildId],
    );
    return result.rows[0]?.configuration;
  }

  async save(configuration: LoggingConfiguration): Promise<void> {
    await this.executor.query(
      `INSERT INTO logging_configuration (bot_id, guild_id, configuration)
       VALUES ($1::uuid, $2::bigint, $3::jsonb)
       ON CONFLICT (bot_id, guild_id)
       DO UPDATE SET configuration = EXCLUDED.configuration, updated_at = now()`,
      [configuration.botId, configuration.guildId, JSON.stringify(configuration)],
    );
  }
}
