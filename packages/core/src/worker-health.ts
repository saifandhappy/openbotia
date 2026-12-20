import type { RequestListener, ServerResponse } from "node:http";

import type { HealthRegistry } from "./health.js";

/** Keep worker readiness and detailed health on the same set of probes. */
export function workerHealthHandler(
  health: HealthRegistry,
  state: object,
  metrics: () => string,
): RequestListener {
  return (request, response) => {
    switch (request.url) {
      case "/livez":
        return json(response, 200, { status: "live" });
      case "/healthz":
      case "/readyz":
        void health.check().then((snapshot) => {
          const ready = snapshot.status === "healthy";
          const result =
            request.url === "/healthz" ? snapshot : { status: ready ? "ready" : "not-ready" };
          json(response, ready ? 200 : 503, { ...result, ...state });
        });
        return;
      case "/metrics":
        response.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
        response.end(metrics());
        return;
      default:
        return json(response, 404, { error: "not_found" });
    }
  };
}

function json(response: ServerResponse, status: number, data: object): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(data));
}
