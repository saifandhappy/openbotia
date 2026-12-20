import { createServer } from "node:http";
import type { Server } from "node:http";

import { HealthRegistry, workerHealthHandler } from "@openbotia/core";
import type { MetricsRegistry } from "@openbotia/core";

export interface BotHealthState {
  database: boolean;
  gateway: boolean;
  tokenConfigured: boolean;
}

export function startHealthServer(
  port: number,
  state: BotHealthState,
  metrics?: MetricsRegistry,
): Server {
  const health = new HealthRegistry()
    .register("database", () => (state.database ? "healthy" : "unhealthy"))
    .register("gateway", () => (!state.tokenConfigured || state.gateway ? "healthy" : "unhealthy"));
  const renderMetrics = () =>
    metrics?.renderPrometheus() ??
    [
      `openbotia_database_ready ${Number(state.database)}`,
      `openbotia_gateway_ready ${Number(state.gateway)}`,
      "",
    ].join("\n");
  return createServer(workerHealthHandler(health, state, renderMetrics)).listen(port, "0.0.0.0");
}
