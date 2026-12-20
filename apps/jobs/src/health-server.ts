import { createServer } from "node:http";
import type { Server } from "node:http";

import { HealthRegistry, workerHealthHandler } from "@openbotia/core";
import type { MetricsRegistry } from "@openbotia/core";

export interface HealthState {
  database: boolean;
  redis: boolean;
  worker: boolean;
}

export function startHealthServer(
  port: number,
  state: HealthState,
  metrics?: MetricsRegistry,
): Server {
  const health = new HealthRegistry()
    .register("database", () => (state.database ? "healthy" : "unhealthy"))
    .register("redis", () => (state.redis ? "healthy" : "unhealthy"))
    .register("worker", () => (state.worker ? "healthy" : "unhealthy"));
  const renderMetrics = () =>
    metrics?.renderPrometheus() ??
    [
      `openbotia_jobs_database_ready ${Number(state.database)}`,
      `openbotia_jobs_redis_ready ${Number(state.redis)}`,
      `openbotia_jobs_worker_ready ${Number(state.worker)}`,
      "",
    ].join("\n");
  return createServer(workerHealthHandler(health, state, renderMetrics)).listen(port, "0.0.0.0");
}
