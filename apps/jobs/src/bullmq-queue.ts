import { createHash } from "node:crypto";

import { Queue } from "bullmq";
import type { ConnectionOptions } from "bullmq";

import type { JobQueue, ScheduledJob } from "@openbotia/core";

export class BullMqJobQueue implements JobQueue {
  private readonly queues = new Map<string, Queue>();
  private readonly connection: ConnectionOptions;

  constructor(connection: ConnectionOptions) {
    this.connection = connection;
  }

  async enqueue(job: ScheduledJob): Promise<void> {
    const queue = this.queue(job.queue);
    const jobId = createHash("sha256").update(job.id).digest("hex");
    const existing = await queue.getJob(jobId);
    if (existing) {
      const existingVersion = (existing.data as { version?: unknown }).version;
      if (existingVersion === job.updatedAt.toISOString()) {
        return;
      }
      const state = await existing.getState();
      if (state === "active") {
        return;
      }
      await existing.remove();
    }
    await queue.add(
      job.type,
      { id: job.id, version: job.updatedAt.toISOString() },
      {
        jobId,
        delay: Math.max(0, job.runAt.getTime() - Date.now()),
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  async close(): Promise<void> {
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
  }

  private queue(name: string): Queue {
    const existing = this.queues.get(name);
    if (existing) {
      return existing;
    }
    const queue = new Queue(name, {
      connection: this.connection,
      defaultJobOptions: {
        removeOnComplete: true,
        removeOnFail: true,
      },
    });
    this.queues.set(name, queue);
    return queue;
  }
}
