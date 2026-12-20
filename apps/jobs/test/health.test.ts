import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { expect, it } from "vitest";

import { startHealthServer } from "../src/health-server.js";

it("reports a live worker as unready until Redis, PostgreSQL and the queue are ready", async () => {
  const state = { database: true, redis: false, worker: true };
  const server = startHealthServer(0, state);
  try {
    if (!server.listening) await once(server, "listening");
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    expect((await fetch(`${origin}/livez`)).status).toBe(200);
    expect((await fetch(`${origin}/readyz`)).status).toBe(503);
    state.redis = true;
    const ready = await fetch(`${origin}/readyz`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: "ready", ...state });
    expect((await fetch(`${origin}/unknown`)).status).toBe(404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
