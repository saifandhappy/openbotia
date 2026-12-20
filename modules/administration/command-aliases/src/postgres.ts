import type { CommandAlias, CommandAliasRepository } from "./service.js";

export interface CommandAliasExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface AliasRow extends Record<string, unknown> {
  bot_id: string;
  guild_id: string;
  shortcut: string;
  target_path: string;
  preset_arguments: string[];
  creator_id: string;
  created_at: Date;
}

export class PostgresCommandAliasRepository implements CommandAliasRepository {
  private readonly executor: CommandAliasExecutor;

  constructor(executor: CommandAliasExecutor) {
    this.executor = executor;
  }

  async list(botId: string, guildId: string): Promise<readonly CommandAlias[]> {
    const result = await this.executor.query<AliasRow>(
      `SELECT * FROM command_aliases
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint
       ORDER BY shortcut`,
      [botId, guildId],
    );
    return result.rows.map(aliasFromRow);
  }

  async get(botId: string, guildId: string, shortcut: string): Promise<CommandAlias | undefined> {
    const result = await this.executor.query<AliasRow>(
      `SELECT * FROM command_aliases
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND shortcut = $3`,
      [botId, guildId, shortcut],
    );
    const row = result.rows[0];
    return row ? aliasFromRow(row) : undefined;
  }

  async save(alias: CommandAlias): Promise<void> {
    await this.executor.query(
      `INSERT INTO command_aliases
         (bot_id, guild_id, shortcut, target_path, preset_arguments, creator_id, created_at)
       VALUES ($1::uuid, $2::bigint, $3, $4, $5::jsonb, $6, $7)
       ON CONFLICT (bot_id, guild_id, shortcut)
       DO UPDATE SET target_path = EXCLUDED.target_path,
         preset_arguments = EXCLUDED.preset_arguments,
         creator_id = EXCLUDED.creator_id`,
      [
        alias.botId,
        alias.guildId,
        alias.shortcut,
        alias.targetPath,
        JSON.stringify(alias.presetArguments),
        alias.creatorId,
        alias.createdAt,
      ],
    );
  }

  async remove(botId: string, guildId: string, shortcut: string): Promise<void> {
    await this.executor.query(
      `DELETE FROM command_aliases
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND shortcut = $3`,
      [botId, guildId, shortcut],
    );
  }

  async reset(botId: string, guildId: string): Promise<void> {
    await this.executor.query(
      `DELETE FROM command_aliases
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint`,
      [botId, guildId],
    );
  }
}

function aliasFromRow(row: AliasRow): CommandAlias {
  return {
    botId: row.bot_id,
    guildId: String(row.guild_id),
    shortcut: row.shortcut,
    targetPath: row.target_path,
    presetArguments: row.preset_arguments,
    creatorId: row.creator_id,
    createdAt: new Date(row.created_at),
    commandExists: true,
  };
}
