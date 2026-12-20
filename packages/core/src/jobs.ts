import type { JsonObject } from "./json.js";
import type { ModuleJobDefinition, ModuleManifest } from "./manifest.js";

export type JobStatus = "pending" | "running" | "completed" | "failed";

export interface ScheduledJob {
  id: string;
  queue: string;
  type: string;
  payload: JsonObject;
  runAt: Date;
  createdAt: Date;
  updatedAt: Date;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  leaseUntil?: Date;
  completedAt?: Date;
  lastError?: string;
}

export interface ScheduleJobInput {
  id: string;
  queue: string;
  type: string;
  payload: JsonObject;
  runAt: Date;
  maxAttempts?: number;
}

export interface JobStore {
  schedule(input: ScheduleJobInput): Promise<ScheduledJob>;
  get(id: string): Promise<ScheduledJob | undefined>;
  listDue(now: Date, limit: number): Promise<readonly ScheduledJob[]>;
  claim(id: string, now: Date, leaseMilliseconds: number): Promise<ScheduledJob | undefined>;
  complete(id: string, completedAt: Date, expectedAttempt?: number): Promise<boolean>;
  fail(id: string, error: string, retryAt: Date, expectedAttempt?: number): Promise<boolean>;
}

export interface JobQueue {
  enqueue(job: ScheduledJob): Promise<void>;
}

export type JobHandler = (job: ScheduledJob) => Promise<void> | void;

export class JobCoordinator {
  private readonly handlers = new Map<string, JobHandler>();
  private readonly store: JobStore;
  private readonly queue: JobQueue;
  private readonly leaseMilliseconds: number;

  constructor(store: JobStore, queue: JobQueue, leaseMilliseconds = 30_000) {
    this.store = store;
    this.queue = queue;
    this.leaseMilliseconds = leaseMilliseconds;
  }

  register(type: string, handler: JobHandler): this {
    if (this.handlers.has(type)) {
      throw new Error(`Job handler "${type}" is already registered.`);
    }
    this.handlers.set(type, handler);
    return this;
  }

  registerModules(manifests: Iterable<ModuleManifest>): this {
    for (const manifest of manifests) {
      for (const declaration of manifest.jobs ?? []) {
        if (!declaration.handler) {
          continue;
        }
        this.register(declaration.type, declaration.handler);
      }
    }
    return this;
  }

  async schedule(input: ScheduleJobInput): Promise<ScheduledJob> {
    const job = await this.store.schedule(input);
    await this.queue.enqueue(job);
    return job;
  }

  async restoreDue(now = new Date(), limit = 100): Promise<number> {
    const jobs = await this.store.listDue(now, limit);
    await Promise.all(jobs.map((job) => this.queue.enqueue(job)));
    return jobs.length;
  }

  async execute(
    id: string,
    now = new Date(),
  ): Promise<"completed" | "failed" | "missing" | "locked"> {
    const claimed = await this.store.claim(id, now, this.leaseMilliseconds);
    if (!claimed) {
      const existing = await this.store.get(id);
      if (existing?.status === "completed") {
        return "completed";
      }
      if (existing?.status === "failed" && existing.attempts >= existing.maxAttempts) {
        return "failed";
      }
      return existing?.status === "running" ? "locked" : "missing";
    }

    const handler = this.handlers.get(claimed.type);
    if (!handler) {
      const error = `No handler is registered for job type "${claimed.type}".`;
      await this.store.fail(
        id,
        error,
        new Date(now.getTime() + this.retryDelay(claimed.attempts)),
        claimed.attempts,
      );
      return "failed";
    }

    try {
      await handler(claimed);
      return (await this.store.complete(id, new Date(), claimed.attempts)) ? "completed" : "locked";
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const nextAttempt = new Date(now.getTime() + this.retryDelay(claimed.attempts));
      await this.store.fail(id, message, nextAttempt, claimed.attempts);
      return "failed";
    }
  }

  private retryDelay(attempt: number): number {
    return Math.min(60_000, 1_000 * 2 ** Math.max(0, attempt - 1));
  }
}

export class JobDeclarationRegistry {
  private readonly jobs = new Map<string, { moduleId: string; definition: ModuleJobDefinition }>();

  registerModules(manifests: Iterable<ModuleManifest>): this {
    for (const manifest of manifests) {
      for (const job of manifest.jobs ?? []) {
        const existing = this.jobs.get(job.type);
        if (existing) {
          throw new Error(
            `Job type "${job.type}" is declared by both "${existing.moduleId}" and "${manifest.id}".`,
          );
        }
        this.jobs.set(job.type, { moduleId: manifest.id, definition: job });
      }
    }
    return this;
  }

  declarations(): readonly ModuleJobDefinition[] {
    return [...this.jobs.values()].map(({ definition }) => definition);
  }

  definition(type: string): ModuleJobDefinition | undefined {
    return this.jobs.get(type)?.definition;
  }
}

export class MemoryJobStore implements JobStore {
  private readonly jobs = new Map<string, ScheduledJob>();

  async schedule(input: ScheduleJobInput): Promise<ScheduledJob> {
    const now = new Date();
    const job: ScheduledJob = {
      id: input.id,
      queue: input.queue,
      type: input.type,
      payload: structuredClone(input.payload),
      runAt: new Date(input.runAt),
      createdAt: this.jobs.get(input.id)?.createdAt ?? now,
      updatedAt: now,
      status: "pending",
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 5,
    };
    this.jobs.set(input.id, job);
    return structuredClone(job);
  }

  async get(id: string): Promise<ScheduledJob | undefined> {
    const job = this.jobs.get(id);
    return job === undefined ? undefined : structuredClone(job);
  }

  async listDue(now: Date, limit: number): Promise<readonly ScheduledJob[]> {
    return [...this.jobs.values()]
      .filter(
        (job) =>
          job.runAt <= now &&
          (((job.status === "pending" || job.status === "failed") &&
            job.attempts < job.maxAttempts) ||
            (job.status === "running" && (job.leaseUntil ?? new Date(0)) <= now)),
      )
      .sort((left, right) => left.runAt.getTime() - right.runAt.getTime())
      .slice(0, limit)
      .map((job) => structuredClone(job));
  }

  async claim(id: string, now: Date, leaseMilliseconds: number): Promise<ScheduledJob | undefined> {
    const job = this.jobs.get(id);
    if (
      !job ||
      job.runAt > now ||
      job.status === "completed" ||
      job.attempts >= job.maxAttempts ||
      (job.status === "running" && (job.leaseUntil ?? new Date(0)) > now)
    ) {
      return undefined;
    }
    job.status = "running";
    job.attempts += 1;
    job.leaseUntil = new Date(now.getTime() + leaseMilliseconds);
    job.updatedAt = now;
    return structuredClone(job);
  }

  async complete(id: string, completedAt: Date, expectedAttempt?: number): Promise<boolean> {
    const job = this.jobs.get(id);
    if (
      !job ||
      job.status !== "running" ||
      (expectedAttempt !== undefined && job.attempts !== expectedAttempt)
    ) {
      return false;
    }
    job.status = "completed";
    job.completedAt = completedAt;
    job.updatedAt = completedAt;
    delete job.leaseUntil;
    delete job.lastError;
    return true;
  }

  async fail(id: string, error: string, retryAt: Date, expectedAttempt?: number): Promise<boolean> {
    const job = this.jobs.get(id);
    if (
      !job ||
      job.status !== "running" ||
      (expectedAttempt !== undefined && job.attempts !== expectedAttempt)
    ) {
      return false;
    }
    job.status = "failed";
    job.lastError = error;
    job.runAt = retryAt;
    job.updatedAt = new Date();
    delete job.leaseUntil;
    return true;
  }

  records(): readonly ScheduledJob[] {
    return [...this.jobs.values()].map((job) => structuredClone(job));
  }
}
