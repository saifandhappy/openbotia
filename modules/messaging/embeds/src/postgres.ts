import type { EmbedRepository, EmbedEditHistory, PostedEmbedCopy, SavedEmbed } from "./service.js";

export interface EmbedExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface SavedRow extends Record<string, unknown> {
  bot_id: string;
  guild_id: string;
  name: string;
  script: string;
  creator_id: string;
  version: number;
  updated_at: Date;
  created_at: Date;
}

interface CopyRow extends Record<string, unknown> {
  bot_id: string;
  guild_id: string;
  saved_name: string;
  channel_id: string;
  message_id: string;
  version: number;
}

export class PostgresEmbedRepository implements EmbedRepository {
  private readonly executor: EmbedExecutor;

  constructor(executor: EmbedExecutor) {
    this.executor = executor;
  }

  async list(botId: string, guildId: string): Promise<readonly SavedEmbed[]> {
    const result = await this.executor.query<SavedRow>(
      `SELECT * FROM saved_embeds
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint ORDER BY name`,
      [botId, guildId],
    );
    return result.rows.map(savedFromRow);
  }

  async get(botId: string, guildId: string, name: string): Promise<SavedEmbed | undefined> {
    const result = await this.executor.query<SavedRow>(
      `SELECT * FROM saved_embeds
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND name = $3`,
      [botId, guildId, name],
    );
    const row = result.rows[0];
    return row ? savedFromRow(row) : undefined;
  }

  async save(embed: SavedEmbed): Promise<void> {
    await this.executor.query(
      `INSERT INTO saved_embeds
         (bot_id, guild_id, name, script, creator_id, version, created_at, updated_at)
       VALUES ($1::uuid, $2::bigint, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (bot_id, guild_id, name)
       DO UPDATE SET script = EXCLUDED.script, version = EXCLUDED.version,
         creator_id = EXCLUDED.creator_id, updated_at = EXCLUDED.updated_at`,
      [
        embed.botId,
        embed.guildId,
        embed.name,
        embed.script,
        embed.creatorId,
        embed.version,
        embed.createdAt,
        embed.updatedAt,
      ],
    );
  }

  async remove(botId: string, guildId: string, name: string): Promise<void> {
    await this.executor.query(
      `DELETE FROM saved_embeds
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND name = $3`,
      [botId, guildId, name],
    );
  }

  async recordCopy(copy: PostedEmbedCopy): Promise<void> {
    await this.executor.query(
      `INSERT INTO posted_embed_copies
         (bot_id, guild_id, saved_name, channel_id, message_id, version)
       VALUES ($1::uuid, $2::bigint, $3, $4, $5, $6)
       ON CONFLICT (bot_id, guild_id, channel_id, message_id)
       DO UPDATE SET saved_name = EXCLUDED.saved_name, version = EXCLUDED.version`,
      [copy.botId, copy.guildId, copy.savedName, copy.channelId, copy.messageId, copy.version],
    );
  }

  async copies(
    botId: string,
    guildId: string,
    savedName: string,
  ): Promise<readonly PostedEmbedCopy[]> {
    const result = await this.executor.query<CopyRow>(
      `SELECT * FROM posted_embed_copies
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND saved_name = $3`,
      [botId, guildId, savedName],
    );
    return result.rows.map((row) => ({
      botId: row.bot_id,
      guildId: String(row.guild_id),
      savedName: row.saved_name,
      channelId: row.channel_id,
      messageId: row.message_id,
      version: row.version,
    }));
  }

  async recordHistory(history: EmbedEditHistory): Promise<void> {
    await this.executor.query(
      `INSERT INTO embed_edit_history
         (bot_id, guild_id, channel_id, message_id, script, edited_at)
       VALUES ($1::uuid, $2::bigint, $3, $4, $5, $6)`,
      [
        history.botId,
        history.guildId,
        history.channelId,
        history.messageId,
        history.script,
        history.editedAt,
      ],
    );
  }
}

function savedFromRow(row: SavedRow): SavedEmbed {
  return {
    botId: row.bot_id,
    guildId: String(row.guild_id),
    name: row.name,
    script: row.script,
    creatorId: row.creator_id,
    version: row.version,
    updatedAt: new Date(row.updated_at),
    createdAt: new Date(row.created_at),
  };
}
