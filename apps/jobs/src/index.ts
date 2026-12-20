import { Worker } from "bullmq";
import { Redis } from "ioredis";
import pino from "pino";

import { JobCoordinator, JobDeclarationRegistry, MetricsRegistry } from "@openbotia/core";
import { createDatabase, PostgresJobStore, runMigrations } from "@openbotia/db";

import { BullMqJobQueue } from "./bullmq-queue.js";
import { loadJobsConfig } from "./config.js";
import { startHealthServer } from "./health-server.js";
import { foundationJobsManifest } from "./job-manifest.js";

const config = loadJobsConfig();
const logger = pino({ level: config.LOG_LEVEL, redact: ["DATABASE_URL", "REDIS_URL"] });
const connection = createDatabase(config.DATABASE_URL);
const metrics = new MetricsRegistry();
metrics.set("openbotia_jobs_database_ready", 0);
metrics.set("openbotia_jobs_redis_ready", 0);
metrics.set("openbotia_jobs_worker_ready", 0);
const health = { database: false, redis: false, worker: false };
const server = startHealthServer(config.HEALTH_PORT, health, metrics);
await runMigrations(connection.pool);
health.database = true;
metrics.set("openbotia_jobs_database_ready", 1);

const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
const queue = new BullMqJobQueue(redis);
const store = new PostgresJobStore(connection.db);
const coordinator = new JobCoordinator(store, queue);
const jobDeclarations = new JobDeclarationRegistry().registerModules([foundationJobsManifest]);
coordinator.registerModules([foundationJobsManifest]);

const worker = new Worker(
  "timed",
  async (job) => {
    const jobId = (job.data as { id?: unknown }).id;
    if (typeof jobId !== "string") {
      throw new Error("The queued job did not include a stable database id.");
    }
    const outcome = await coordinator.execute(jobId);
    if (outcome === "failed") {
      metrics.increment("openbotia_jobs_failed_total", 1, { job: job.name });
      logger.warn({ jobId }, "Job failed and was retained in PostgreSQL for retry.");
    } else if (outcome === "completed") {
      metrics.increment("openbotia_jobs_completed_total", 1, { job: job.name });
    }
  },
  { connection: redis, concurrency: 10 },
);

worker.on("ready", () => {
  health.worker = true;
  metrics.set("openbotia_jobs_worker_ready", 1);
  logger.info(
    { jobTypes: jobDeclarations.declarations().map((job) => job.type) },
    "Timed job worker is ready.",
  );
});
worker.on("failed", (job, error) => {
  logger.error(
    { jobId: job?.id, jobType: job?.name, error: error.message },
    "Job execution failed.",
  );
});
worker.on("error", (error) => {
  health.worker = false;
  metrics.set("openbotia_jobs_worker_ready", 0);
  logger.error({ error: error.message }, "Job worker emitted an error.");
});

redis.on("ready", () => {
  health.redis = true;
  metrics.set("openbotia_jobs_redis_ready", 1);
});
redis.on("error", (error) => {
  health.redis = false;
  metrics.set("openbotia_jobs_redis_ready", 0);
  logger.error({ error: error.message }, "Redis connection failed.");
});

const restored = await coordinator.restoreDue();
metrics.increment("openbotia_jobs_recovered_total", restored);
const sweeper = setInterval(() => {
  void coordinator
    .restoreDue()
    .then((count) => {
      metrics.increment("openbotia_jobs_recovered_total", count);
      if (count > 0) {
        logger.info({ count }, "Recovered due jobs from PostgreSQL.");
      }
    })
    .catch((error: unknown) => {
      logger.error(
        { error: error instanceof Error ? error.message : String(error) },
        "Job sweeper failed.",
      );
    });
}, 15_000);
sweeper.unref();

let stopping = false;
async function stop(signal: string): Promise<void> {
  if (stopping) {
    return;
  }
  stopping = true;
  logger.info({ signal }, "Stopping job worker.");
  clearInterval(sweeper);
  await worker.close();
  await queue.close();
  redis.disconnect();
  await connection.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

process.once("SIGTERM", () => {
  void stop("SIGTERM");
});
process.once("SIGINT", () => {
  void stop("SIGINT");
});
