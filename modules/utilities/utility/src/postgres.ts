import type { Reminder, UtilityRepository, WatchedThread } from "./service.js";

export interface UtilityExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

interface ReminderRow extends Record<string, unknown> {
  id: string;
  bot_id: string;
  guild_id: string | null;
  channel_id: string | null;
  owner_id: string;
  text: string;
  run_at: Date;
  repeat_ms: string | number | null;
  created_at: Date;
  completed_at: Date | null;
}

interface ThreadRow extends Record<string, unknown> {
  bot_id: string;
  guild_id: string;
  thread_id: string;
  creator_id: string;
  watched_at: Date;
}

export class PostgresUtilityRepository implements UtilityRepository {
  private readonly executor: UtilityExecutor;

  constructor(executor: UtilityExecutor) {
    this.executor = executor;
  }

  async saveReminder(reminder: Reminder): Promise<void> {
    await this.executor.query(
      `INSERT INTO utility_reminders
         (id, bot_id, guild_id, channel_id, owner_id, text, run_at, repeat_ms, created_at, completed_at)
       VALUES ($1::uuid, $2::uuid, $3::bigint, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET run_at = EXCLUDED.run_at,
         completed_at = EXCLUDED.completed_at, repeat_ms = EXCLUDED.repeat_ms`,
      [
        reminder.id,
        reminder.botId,
        reminder.guildId ?? null,
        reminder.channelId ?? null,
        reminder.ownerId,
        reminder.text,
        reminder.runAt,
        reminder.repeatMs ?? null,
        reminder.createdAt,
        reminder.completedAt ?? null,
      ],
    );
  }

  async getReminder(botId: string, ownerId: string, id: string): Promise<Reminder | undefined> {
    const result = await this.executor.query<ReminderRow>(
      `SELECT * FROM utility_reminders
       WHERE id = $1::uuid AND bot_id = $2::uuid AND owner_id = $3`,
      [id, botId, ownerId],
    );
    const row = result.rows[0];
    return row ? reminderFromRow(row) : undefined;
  }

  async listReminders(botId: string, ownerId: string): Promise<readonly Reminder[]> {
    const result = await this.executor.query<ReminderRow>(
      `SELECT * FROM utility_reminders
       WHERE bot_id = $1::uuid AND owner_id = $2
       ORDER BY run_at`,
      [botId, ownerId],
    );
    return result.rows.map(reminderFromRow);
  }

  async deleteReminder(botId: string, ownerId: string, id: string): Promise<boolean> {
    const result = await this.executor.query<{ id: string }>(
      `DELETE FROM utility_reminders
       WHERE id = $1::uuid AND bot_id = $2::uuid AND owner_id = $3
       RETURNING id`,
      [id, botId, ownerId],
    );
    return result.rows.length > 0;
  }

  async clearReminders(botId: string, ownerId: string): Promise<number> {
    const result = await this.executor.query<{ id: string }>(
      `DELETE FROM utility_reminders
       WHERE bot_id = $1::uuid AND owner_id = $2 RETURNING id`,
      [botId, ownerId],
    );
    return result.rows.length;
  }

  async timezone(botId: string, userId: string): Promise<string | undefined> {
    const result = await this.executor.query<{ timezone: string }>(
      `SELECT timezone FROM utility_timezones WHERE bot_id = $1::uuid AND user_id = $2`,
      [botId, userId],
    );
    return result.rows[0]?.timezone;
  }

  async setTimezone(botId: string, userId: string, timezone: string): Promise<void> {
    await this.executor.query(
      `INSERT INTO utility_timezones (bot_id, user_id, timezone)
       VALUES ($1::uuid, $2, $3)
       ON CONFLICT (bot_id, user_id)
       DO UPDATE SET timezone = EXCLUDED.timezone, updated_at = now()`,
      [botId, userId, timezone],
    );
  }

  async watchThread(record: WatchedThread): Promise<void> {
    await this.executor.query(
      `INSERT INTO utility_watched_threads
         (bot_id, guild_id, thread_id, creator_id, watched_at)
       VALUES ($1::uuid, $2::bigint, $3, $4, $5)
       ON CONFLICT (bot_id, guild_id, thread_id) DO NOTHING`,
      [record.botId, record.guildId, record.threadId, record.creatorId, record.watchedAt],
    );
  }

  async unwatchThread(botId: string, guildId: string, threadId: string): Promise<void> {
    await this.executor.query(
      `DELETE FROM utility_watched_threads
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND thread_id = $3`,
      [botId, guildId, threadId],
    );
  }

  async watchedThreads(botId: string, guildId: string): Promise<readonly WatchedThread[]> {
    const result = await this.executor.query<ThreadRow>(
      `SELECT * FROM utility_watched_threads
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint ORDER BY watched_at`,
      [botId, guildId],
    );
    return result.rows.map((row) => ({
      botId: row.bot_id,
      guildId: String(row.guild_id),
      threadId: row.thread_id,
      creatorId: row.creator_id,
      watchedAt: new Date(row.watched_at),
    }));
  }

  async isThreadWatched(botId: string, guildId: string, threadId: string): Promise<boolean> {
    const result = await this.executor.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM utility_watched_threads
         WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND thread_id = $3
       ) AS present`,
      [botId, guildId, threadId],
    );
    return result.rows[0]?.present === true;
  }
}

function reminderFromRow(row: ReminderRow): Reminder {
  return {
    id: row.id,
    botId: row.bot_id,
    ...(row.guild_id ? { guildId: String(row.guild_id) } : {}),
    ...(row.channel_id ? { channelId: row.channel_id } : {}),
    ownerId: row.owner_id,
    text: row.text,
    runAt: new Date(row.run_at),
    ...(row.repeat_ms !== null ? { repeatMs: Number(row.repeat_ms) } : {}),
    createdAt: new Date(row.created_at),
    ...(row.completed_at ? { completedAt: new Date(row.completed_at) } : {}),
  };
}
