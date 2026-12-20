import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { MetricsRegistry } from "@openbotia/core";

import { startHealthServer } from "../src/health-server.js";

const servers: Array<ReturnType<typeof startHealthServer>> = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

describe("bot health server", () => {
  it("allows offline startup and requires the gateway once a token is configured", async () => {
    const state = { database: true, gateway: false, tokenConfigured: false };
    const server = startHealthServer(0, state);
    servers.push(server);
    await listening(server);
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    expect((await fetch(`${origin}/readyz`)).status).toBe(200);
    state.tokenConfigured = true;
    expect((await fetch(`${origin}/readyz`)).status).toBe(503);
    expect((await fetch(`${origin}/healthz`)).status).toBe(503);
    expect((await fetch(`${origin}/livez`)).status).toBe(200);
  });

  it("exposes readiness, component health, and Prometheus metrics", async () => {
    const metrics = new MetricsRegistry();
    metrics.increment("openbotia_test_command_total", 1, { command: "info" });
    const server = startHealthServer(
      0,
      { database: true, gateway: true, tokenConfigured: true },
      metrics,
    );
    servers.push(server);
    await listening(server);
    const port = (server.address() as AddressInfo).port;

    const health = await fetch(`http://127.0.0.1:${port}/healthz`).then((response) => ({
      status: response.status,
      body: response.json(),
    }));
    expect(health.status).toBe(200);
    await expect(health.body).resolves.toMatchObject({
      status: "healthy",
      checks: { database: { status: "healthy" } },
    });
    const rendered = await fetch(`http://127.0.0.1:${port}/metrics`).then((response) =>
      response.text(),
    );
    expect(rendered).toContain('openbotia_test_command_total{command="info"} 1');
  });
});

function listening(server: ReturnType<typeof startHealthServer>): Promise<void> {
  if (server.listening) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
}
