import { and, eq, lt, lte, or, sql } from "drizzle-orm";

import type { JobStatus, JobStore, ScheduledJob, ScheduleJobInput } from "@openbotia/core";

import type { OpenBotiaDatabase } from "./database.js";
import { scheduledJobs } from "./schema.js";

export class PostgresJobStore implements JobStore {
  private readonly db: OpenBotiaDatabase;

  constructor(db: OpenBotiaDatabase) {
    this.db = db;
  }

  async schedule(input: ScheduleJobInput): Promise<ScheduledJob> {
    const [row] = await this.db
      .insert(scheduledJobs)
      .values({
        id: input.id,
        queue: input.queue,
        type: input.type,
        payload: input.payload,
        runAt: input.runAt,
        maxAttempts: input.maxAttempts ?? 5,
      })
      .onConflictDoUpdate({
        target: scheduledJobs.id,
        set: {
          queue: input.queue,
          type: input.type,
          payload: input.payload,
          runAt: input.runAt,
          status: "pending",
          attempts: 0,
          maxAttempts: input.maxAttempts ?? 5,
          leaseUntil: null,
          completedAt: null,
          lastError: null,
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!row) {
      throw new Error(`Job "${input.id}" could not be scheduled.`);
    }
    return fromRow(row);
  }

  async get(id: string): Promise<ScheduledJob | undefined> {
    const [row] = await this.db
      .select()
      .from(scheduledJobs)
      .where(eq(scheduledJobs.id, id))
      .limit(1);
    return row ? fromRow(row) : undefined;
  }

  async listDue(now: Date, limit: number): Promise<readonly ScheduledJob[]> {
    const rows = await this.db
      .select()
      .from(scheduledJobs)
      .where(
        and(
          lte(scheduledJobs.runAt, now),
          or(
            and(
              eq(scheduledJobs.status, "pending"),
              lt(scheduledJobs.attempts, scheduledJobs.maxAttempts),
            ),
            and(
              eq(scheduledJobs.status, "failed"),
              lt(scheduledJobs.attempts, scheduledJobs.maxAttempts),
            ),
            and(
              eq(scheduledJobs.status, "running"),
              or(sql`${scheduledJobs.leaseUntil} IS NULL`, lte(scheduledJobs.leaseUntil, now)),
            ),
          ),
        ),
      )
      .orderBy(scheduledJobs.runAt)
      .limit(limit);
    return rows.map(fromRow);
  }

  async claim(id: string, now: Date, leaseMilliseconds: number): Promise<ScheduledJob | undefined> {
    const eligible = and(
      eq(scheduledJobs.id, id),
      lte(scheduledJobs.runAt, now),
      lt(scheduledJobs.attempts, scheduledJobs.maxAttempts),
      or(
        eq(scheduledJobs.status, "pending"),
        eq(scheduledJobs.status, "failed"),
        and(
          eq(scheduledJobs.status, "running"),
          or(sql`${scheduledJobs.leaseUntil} IS NULL`, lte(scheduledJobs.leaseUntil, now)),
        ),
      ),
    );
    const [row] = await this.db
      .update(scheduledJobs)
      .set({
        status: "running",
        attempts: sql`${scheduledJobs.attempts} + 1`,
        leaseUntil: new Date(now.getTime() + leaseMilliseconds),
        updatedAt: now,
      })
      .where(eligible)
      .returning();
    return row ? fromRow(row) : undefined;
  }

  async complete(id: string, completedAt: Date, expectedAttempt?: number): Promise<boolean> {
    const rows = await this.db
      .update(scheduledJobs)
      .set({
        status: "completed",
        completedAt,
        leaseUntil: null,
        lastError: null,
        updatedAt: completedAt,
      })
      .where(
        and(
          eq(scheduledJobs.id, id),
          eq(scheduledJobs.status, "running"),
          ...(expectedAttempt === undefined ? [] : [eq(scheduledJobs.attempts, expectedAttempt)]),
        ),
      )
      .returning({ id: scheduledJobs.id });
    return rows.length === 1;
  }

  async fail(id: string, error: string, retryAt: Date, expectedAttempt?: number): Promise<boolean> {
    const rows = await this.db
      .update(scheduledJobs)
      .set({
        status: "failed",
        lastError: error.slice(0, 8_000),
        runAt: retryAt,
        leaseUntil: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(scheduledJobs.id, id),
          eq(scheduledJobs.status, "running"),
          ...(expectedAttempt === undefined ? [] : [eq(scheduledJobs.attempts, expectedAttempt)]),
        ),
      )
      .returning({ id: scheduledJobs.id });
    return rows.length === 1;
  }
}

type JobRow = typeof scheduledJobs.$inferSelect;

function fromRow(row: JobRow): ScheduledJob {
  return {
    id: row.id,
    queue: row.queue,
    type: row.type,
    payload: row.payload,
    runAt: row.runAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    status: row.status as JobStatus,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    ...(row.leaseUntil ? { leaseUntil: row.leaseUntil } : {}),
    ...(row.completedAt ? { completedAt: row.completedAt } : {}),
    ...(row.lastError ? { lastError: row.lastError } : {}),
  };
}
