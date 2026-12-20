import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";

import { eventFactory } from "./events.mjs";
import { latencySummary, round } from "./metrics.mjs";

export async function runLoadTest(profile, options = {}) {
  const startedAt = performance.now();
  const eventFor = eventFactory(profile, options.replayEvents);
  const processor = options.processor || localProcessor;
  const totalEvents = Math.max(1, Math.round(profile.durationSeconds * profile.eventsPerSecond));
  const eventLatencies = [];
  const commandLatencies = [];
  const failures = [];
  let submitted = 0;
  let completed = 0;
  let queueDrops = 0;
  let maxBacklog = 0;

  const work = new WorkPool(
    profile,
    async (event) => {
      const eventStarted = performance.now();
      try {
        await processor(event);
        const duration = performance.now() - eventStarted;
        eventLatencies.push(duration);
        if (event.kind === "command") {
          commandLatencies.push(duration);
        }
        completed += 1;
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    },
    (backlog) => {
      maxBacklog = Math.max(maxBacklog, backlog);
    },
  );

  while (submitted < totalEvents) {
    const elapsedMs = performance.now() - startedAt;
    const due = Math.min(totalEvents, Math.floor((elapsedMs / 1000) * profile.eventsPerSecond));
    while (submitted < due) {
      if (!work.enqueue(eventFor(submitted))) {
        queueDrops += 1;
      }
      submitted += 1;
    }
    if (due === submitted) {
      const untilNext = ((submitted + 1) / profile.eventsPerSecond) * 1000 - elapsedMs;
      await sleep(Math.max(0, Math.min(25, untilNext)));
    }
  }

  await work.drain();
  const elapsedMs = performance.now() - startedAt;
  const elapsedSeconds = Math.max(elapsedMs / 1000, 0.001);
  const dropped = queueDrops + failures.length;
  const dropRate = dropped / submitted;
  const throughput = completed / elapsedSeconds;
  const throughputRatio = throughput / profile.eventsPerSecond;
  const eventLatency = latencySummary(eventLatencies);
  const commandLatency = latencySummary(commandLatencies);
  const failuresSummary = [...new Set(failures)].slice(0, 10).map((message) => ({
    message,
    count: failures.filter((value) => value === message).length,
  }));
  const checks = evaluateChecks(profile, {
    dropped,
    commandLatency,
    eventLatency,
    dropRate,
    throughputRatio,
    maxBacklog,
  });

  return {
    schemaVersion: 1,
    profile: profile.name,
    scale: {
      guilds: profile.guilds,
      shards: profile.shards,
      workers: profile.workers,
      targetEventsPerSecond: profile.eventsPerSecond,
    },
    events: {
      submitted,
      completed,
      dropped,
      queueDrops,
      processingFailures: failures.length,
      dropRate: round(dropRate),
      achievedEventsPerSecond: round(throughput),
      throughputRatio: round(throughputRatio),
      maxBacklog,
    },
    latency: {
      allEvents: eventLatency,
      commands: commandLatency,
    },
    durationSeconds: round(elapsedSeconds),
    passed: checks.every((check) => check.passed),
    checks,
    sampleFailures: failuresSummary,
    generatedAt: new Date().toISOString(),
  };
}

function evaluateChecks(profile, observed) {
  const checks = [];
  addCheck(
    checks,
    "dropped-events",
    observed.dropped,
    profile.thresholds.maxDroppedEvents,
    "less-than-or-equal",
  );
  addCheck(
    checks,
    "command-p95",
    observed.commandLatency.p95Ms,
    profile.thresholds.maxCommandP95Ms,
    "less-than-or-equal",
  );
  addCheck(
    checks,
    "event-p99",
    observed.eventLatency.p99Ms,
    profile.thresholds.maxEventP99Ms,
    "less-than-or-equal",
  );
  addCheck(
    checks,
    "drop-rate",
    observed.dropRate,
    profile.thresholds.maxDropRate,
    "less-than-or-equal",
  );
  addCheck(
    checks,
    "throughput-ratio",
    observed.throughputRatio,
    profile.thresholds.minThroughputRatio,
    "greater-than-or-equal",
  );
  addCheck(
    checks,
    "max-backlog",
    observed.maxBacklog,
    profile.thresholds.maxBacklog,
    "less-than-or-equal",
  );
  return checks;
}

function addCheck(checks, name, actual, expected, operator) {
  checks.push({
    name,
    actual: round(actual),
    expected,
    operator,
    passed: operator === "less-than-or-equal" ? actual <= expected : actual >= expected,
  });
}

class WorkPool {
  constructor(profile, processor, observeBacklog) {
    this.concurrency = profile.concurrency;
    this.maxQueueDepth = profile.maxQueueDepth;
    this.processor = processor;
    this.observeBacklog = observeBacklog;
    this.queue = [];
    this.active = 0;
    this.waiters = [];
  }

  enqueue(event) {
    if (this.queue.length >= this.maxQueueDepth) {
      return false;
    }
    this.queue.push(event);
    this.observeBacklog(this.queue.length);
    this.pump();
    return true;
  }

  async drain() {
    if (this.active === 0 && this.queue.length === 0) {
      return;
    }
    await new Promise((resolve) => this.waiters.push(resolve));
  }

  pump() {
    while (this.active < this.concurrency && this.queue.length > 0) {
      const event = this.queue.shift();
      this.active += 1;
      void this.processor(event).finally(() => {
        this.active -= 1;
        this.pump();
        if (this.active === 0 && this.queue.length === 0) {
          for (const resolve of this.waiters.splice(0)) {
            resolve();
          }
        }
      });
    }
  }
}

async function localProcessor(event) {
  await sleep(event.kind === "command" ? 2 : 1);
}
