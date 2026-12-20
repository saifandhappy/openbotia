import type { SetupRepository, SetupRun } from "./service.js";

export interface SetupExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface RunRow extends Record<string, unknown> {
  id: string;
  state: SetupRun;
}

export class PostgresSetupRepository implements SetupRepository {
  private readonly executor: SetupExecutor;

  constructor(executor: SetupExecutor) {
    this.executor = executor;
  }

  async saveRun(run: SetupRun): Promise<void> {
    await this.executor.query(
      `INSERT INTO setup_runs (id, bot_id, guild_id, state)
       VALUES ($1::uuid, $2::uuid, $3::bigint, $4::jsonb)
       ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`,
      [run.id, run.botId, run.guildId, JSON.stringify(run)],
    );
  }

  async getRun(botId: string, guildId: string, id: string): Promise<SetupRun | undefined> {
    const result = await this.executor.query<RunRow>(
      `SELECT id, state FROM setup_runs
       WHERE id = $1::uuid AND bot_id = $2::uuid AND guild_id = $3::bigint`,
      [id, botId, guildId],
    );
    return result.rows[0]?.state;
  }

  async latestRun(botId: string, guildId: string): Promise<SetupRun | undefined> {
    const result = await this.executor.query<RunRow>(
      `SELECT id, state FROM setup_runs
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint
       ORDER BY updated_at DESC LIMIT 1`,
      [botId, guildId],
    );
    return result.rows[0]?.state;
  }

  async setPersonalPrefix(botId: string, userId: string, prefix: string | null): Promise<void> {
    if (prefix === null) {
      await this.executor.query(
        `DELETE FROM setup_personal_prefixes WHERE bot_id = $1::uuid AND user_id = $2`,
        [botId, userId],
      );
      return;
    }
    await this.executor.query(
      `INSERT INTO setup_personal_prefixes (bot_id, user_id, prefix)
       VALUES ($1::uuid, $2, $3)
       ON CONFLICT (bot_id, user_id)
       DO UPDATE SET prefix = EXCLUDED.prefix, updated_at = now()`,
      [botId, userId, prefix],
    );
  }

  async getPersonalPrefix(botId: string, userId: string): Promise<string | undefined> {
    const result = await this.executor.query<{ prefix: string }>(
      `SELECT prefix FROM setup_personal_prefixes
       WHERE bot_id = $1::uuid AND user_id = $2`,
      [botId, userId],
    );
    return result.rows[0]?.prefix;
  }
}
