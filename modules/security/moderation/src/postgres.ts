import type { CreateCaseInput, ModerationCase, ModerationRepository } from "./service.js";

export interface PostgresQueryResult<Row extends Record<string, unknown>> {
  rows: Row[];
}

export interface PostgresExecutor {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<PostgresQueryResult<Row>>;
}

interface CaseRow extends Record<string, unknown> {
  id: string;
  case_number: number;
  bot_id: string;
  guild_id: string;
  action: ModerationCase["action"];
  target_id: string;
  moderator_id: string;
  reason: string;
  created_at: Date;
  expires_at: Date | null;
  details: Record<string, unknown>;
}

export class PostgresModerationRepository implements ModerationRepository {
  private readonly executor: PostgresExecutor;

  constructor(executor: PostgresExecutor) {
    this.executor = executor;
  }

  async createCase(input: CreateCaseInput): Promise<ModerationCase> {
    const result = await this.executor.query<CaseRow>(
      `WITH lock AS MATERIALIZED (
         SELECT pg_advisory_xact_lock(hashtextextended($1::text || ':' || $2::text, 0))
       ),
       next_case AS (
         SELECT COALESCE(MAX(case_number), 0) + 1 AS case_number
         FROM moderation_cases
         WHERE bot_id = $1::uuid AND guild_id = $2::bigint
       )
       INSERT INTO moderation_cases
         (case_number, bot_id, guild_id, action, target_id, moderator_id, reason, expires_at, details)
       SELECT next_case.case_number, $1::uuid, $2::bigint, $3, $4, $5, $6, $7, $8::jsonb
       FROM next_case CROSS JOIN lock
       RETURNING *`,
      [
        input.botId,
        input.guildId,
        input.action,
        input.targetId,
        input.moderatorId,
        input.reason,
        input.expiresAt ?? null,
        JSON.stringify(input.details ?? {}),
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("PostgreSQL did not return the created moderation case.");
    return caseFromRow(row);
  }

  async listCases(
    botId: string,
    guildId: string,
    targetId?: string,
  ): Promise<readonly ModerationCase[]> {
    const result = await this.executor.query<CaseRow>(
      `SELECT * FROM moderation_cases
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint
         AND ($3::text IS NULL OR target_id = $3::text)
       ORDER BY case_number DESC`,
      [botId, guildId, targetId ?? null],
    );
    return result.rows.map(caseFromRow);
  }

  async updateReason(
    botId: string,
    guildId: string,
    caseId: string,
    reason: string,
  ): Promise<ModerationCase | undefined> {
    const result = await this.executor.query<CaseRow>(
      `UPDATE moderation_cases SET reason = $4, updated_at = now()
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND id = $3::uuid
       RETURNING *`,
      [botId, guildId, caseId, reason],
    );
    const row = result.rows[0];
    return row ? caseFromRow(row) : undefined;
  }

  async isHardBanned(botId: string, guildId: string, userId: string): Promise<boolean> {
    const result = await this.executor.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM moderation_hard_bans
         WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND user_id = $3
       ) AS present`,
      [botId, guildId, userId],
    );
    return result.rows[0]?.present === true;
  }

  async setHardBan(botId: string, guildId: string, userId: string, caseId: string): Promise<void> {
    await this.executor.query(
      `INSERT INTO moderation_hard_bans (bot_id, guild_id, user_id, case_id)
       VALUES ($1::uuid, $2::bigint, $3, $4::uuid)
       ON CONFLICT (bot_id, guild_id, user_id) DO UPDATE SET case_id = EXCLUDED.case_id`,
      [botId, guildId, userId, caseId],
    );
  }

  async removeHardBan(botId: string, guildId: string, userId: string): Promise<void> {
    await this.executor.query(
      `DELETE FROM moderation_hard_bans
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND user_id = $3`,
      [botId, guildId, userId],
    );
  }

  async saveJailRoles(
    botId: string,
    guildId: string,
    memberId: string,
    roleIds: readonly string[],
  ): Promise<void> {
    await this.executor.query(
      `INSERT INTO moderation_jail_records (bot_id, guild_id, member_id, role_ids)
       VALUES ($1::uuid, $2::bigint, $3, $4::jsonb)
       ON CONFLICT (bot_id, guild_id, member_id)
       DO UPDATE SET role_ids = EXCLUDED.role_ids, created_at = now()`,
      [botId, guildId, memberId, JSON.stringify(roleIds)],
    );
  }

  async takeJailRoles(
    botId: string,
    guildId: string,
    memberId: string,
  ): Promise<readonly string[]> {
    const result = await this.executor.query<{ role_ids: string[] }>(
      `DELETE FROM moderation_jail_records
       WHERE bot_id = $1::uuid AND guild_id = $2::bigint AND member_id = $3
       RETURNING role_ids`,
      [botId, guildId, memberId],
    );
    return result.rows[0]?.role_ids ?? [];
  }
}

function caseFromRow(row: CaseRow): ModerationCase {
  return {
    id: row.id,
    number: row.case_number,
    botId: row.bot_id,
    guildId: String(row.guild_id),
    action: row.action,
    targetId: row.target_id,
    moderatorId: row.moderator_id,
    reason: row.reason,
    createdAt: new Date(row.created_at),
    ...(row.expires_at ? { expiresAt: new Date(row.expires_at) } : {}),
    ...(Object.keys(row.details).length > 0 ? { details: row.details } : {}),
  };
}
