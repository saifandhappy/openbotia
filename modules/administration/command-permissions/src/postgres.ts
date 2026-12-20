import type { CommandPermissionConfiguration, CommandPermissionRepository } from "./service.js";

export interface CommandPermissionExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

export class PostgresCommandPermissionRepository implements CommandPermissionRepository {
  private readonly executor: CommandPermissionExecutor;

  constructor(executor: CommandPermissionExecutor) {
    this.executor = executor;
  }

  async get(botId: string, guildId: string): Promise<CommandPermissionConfiguration | undefined> {
    const result = await this.executor.query<{ configuration: CommandPermissionConfiguration }>(
      `SELECT configuration FROM command_permission_configuration
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint`,
      [botId, guildId],
    );
    return result.rows[0]?.configuration;
  }

  async save(configuration: CommandPermissionConfiguration): Promise<void> {
    await this.executor.query(
      `INSERT INTO command_permission_configuration (bot_id, guild_id, configuration)
       VALUES ($1::uuid, $2::bigint, $3::jsonb)
       ON CONFLICT (bot_id, guild_id)
       DO UPDATE SET configuration = EXCLUDED.configuration, updated_at = now()`,
      [configuration.botId, configuration.guildId, JSON.stringify(configuration)],
    );
  }
}
