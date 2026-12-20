import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";
import test from "node:test";

import { loadReplayEvents } from "../src/events.mjs";
import { validateProfile } from "../src/profile.mjs";
import { runLoadTest } from "../src/runner.mjs";

function profile(overrides = {}) {
  return validateProfile({
    schemaVersion: 1,
    name: "unit",
    durationSeconds: 0.1,
    eventsPerSecond: 100,
    shards: 4,
    workers: 2,
    guilds: 100,
    concurrency: 4,
    maxQueueDepth: 100,
    commandEvery: 5,
    requestTimeoutMs: 1000,
    thresholds: {
      maxCommandP95Ms: 1000,
      maxEventP99Ms: 1000,
      maxDroppedEvents: 10,
      maxDropRate: 0,
      minThroughputRatio: 0.5,
      maxBacklog: 100,
    },
    ...overrides,
  });
}

test("replays NDJSON and preserves bounded traffic shape", async () => {
  const path = fileURLToPath(new URL("events.ndjson", import.meta.url));
  const replay = await loadReplayEvents(path);
  const shards = new Set();

  const report = await runLoadTest(profile(), {
    replayEvents: replay,
    processor: async (event) => {
      shards.add(event.shardId);
      await sleep(1);
    },
  });

  assert.equal(report.events.submitted, 10);
  assert.equal(report.events.completed, 10);
  assert.equal(report.events.dropped, 0);
  assert.equal(report.passed, true);
  assert.deepEqual([...shards].sort(), [0, 1]);
});

test("drops new events instead of growing an unbounded queue", async () => {
  const report = await runLoadTest(
    profile({
      durationSeconds: 0.1,
      eventsPerSecond: 100,
      concurrency: 1,
      maxQueueDepth: 1,
    }),
    {
      processor: async () => sleep(20),
    },
  );

  assert.ok(report.events.dropped > 0);
  assert.equal(report.events.maxBacklog, 1);
  assert.equal(report.passed, false);
});

test("rejects unsafe scale configuration", () => {
  assert.throws(
    () =>
      profile({
        shards: 2,
        workers: 3,
      }),
    /workers cannot exceed shards/u,
  );
});

test("ships a report schema for generated results", async () => {
  const schema = JSON.parse(
    await readFile(fileURLToPath(new URL("../report.schema.json", import.meta.url)), "utf8"),
  );
  assert.equal(schema.properties.schemaVersion.const, 1);
  assert.ok(schema.required.includes("events"));
  assert.ok(schema.required.includes("checks"));
});
