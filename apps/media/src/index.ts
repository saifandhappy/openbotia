export interface MediaResourcePolicy {
  maxWallTimeMs: number;
  maxMemoryMiB: number;
  maxInputBytes: number;
  maxInputPixels: number;
  maxFrames: number;
  maxOutputBytes: number;
  maxFlashHz: number;
}

export interface MediaWorkerJob {
  id: string;
  botId: string;
  guildId: string;
  requestedBy: string;
  operation: string;
  sourceObjectKey: string;
  animatedOutput: boolean;
  parameters: Readonly<Record<string, string | number | boolean>>;
  metadata: {
    bytes: number;
    width: number;
    height: number;
    frames?: number;
  };
  limits: MediaResourcePolicy;
}

export interface MediaWorkerResult {
  jobId: string;
  outputObjectKey: string;
  contentType: string;
  bytes: number;
  width: number;
  height: number;
  frames?: number;
}

export interface SandboxedMediaAdapter {
  readonly descriptor: {
    name: string;
    network: "disabled";
    supports: readonly string[];
  };
  run(job: MediaWorkerJob, signal: AbortSignal): Promise<MediaWorkerResult>;
  kill(jobId: string): Promise<void>;
}

export interface MediaQueueConsumer {
  consume(
    queueName: "media",
    handler: (job: MediaWorkerJob) => Promise<MediaWorkerResult>,
  ): Promise<void>;
}

export interface ObjectStoreAdapter {
  claim(key: string): Promise<string>;
  release(key: string): Promise<void>;
}

export const MEDIA_DEFAULT_RESOURCE_POLICY: MediaResourcePolicy = {
  maxWallTimeMs: 30_000,
  maxMemoryMiB: 512,
  maxInputBytes: 20 * 1024 * 1024,
  maxInputPixels: 40_000_000,
  maxFrames: 300,
  maxOutputBytes: 25 * 1024 * 1024,
  maxFlashHz: 3,
};

export function validateWorkerJob(job: MediaWorkerJob): void {
  const limits = mergeLimits(MEDIA_DEFAULT_RESOURCE_POLICY, job.limits);
  if (job.metadata.bytes > limits.maxInputBytes) {
    throw new Error("The media input exceeds its byte limit.");
  }
  if (job.metadata.width < 1 || job.metadata.height < 1) {
    throw new Error("The media dimensions are invalid.");
  }
  if (
    job.metadata.width * job.metadata.height * (job.metadata.frames ?? 1) >
    limits.maxInputPixels
  ) {
    throw new Error("The media input exceeds its pixel limit.");
  }
  if ((job.metadata.frames ?? 1) > limits.maxFrames) {
    throw new Error("The media input exceeds its frame limit.");
  }
  if (job.animatedOutput && job.operation === "pulse") {
    if (limits.maxFlashHz > MEDIA_DEFAULT_RESOURCE_POLICY.maxFlashHz) {
      throw new Error("Animated flash output exceeds the safety cap.");
    }
  }
}

export class MediaWorker {
  private readonly adapter: SandboxedMediaAdapter;
  private readonly policy: MediaResourcePolicy;
  private readonly objectStore: ObjectStoreAdapter;
  private readonly activeJobs = new Map<string, AbortController>();

  constructor(
    adapter: SandboxedMediaAdapter,
    policy: Partial<MediaResourcePolicy>,
    objectStore: ObjectStoreAdapter,
  ) {
    if (adapter.descriptor.network !== "disabled") {
      throw new Error("Media sandboxes must run with network disabled.");
    }
    this.adapter = adapter;
    this.policy = mergeLimits(MEDIA_DEFAULT_RESOURCE_POLICY, policy);
    this.objectStore = objectStore;
  }

  configured(): boolean {
    return this.adapter.descriptor.supports.length > 0;
  }

  async process(job: MediaWorkerJob): Promise<MediaWorkerResult> {
    validateWorkerJob({ ...job, limits: mergeLimits(this.policy, job.limits) });
    if (!this.adapter.descriptor.supports.includes(job.operation)) {
      throw new Error(`Operation "${job.operation}" is unavailable in this worker.`);
    }
    const lease = await this.objectStore.claim(job.sourceObjectKey);
    void lease;
    const controller = new AbortController();
    this.activeJobs.set(job.id, controller);
    let timeout: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([
        this.adapter.run(job, controller.signal),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            controller.abort();
            void this.adapter.kill(job.id);
            reject(new Error("The media worker exceeded its time limit."));
          }, this.policy.maxWallTimeMs);
        }),
      ]);
      if (result.bytes > this.policy.maxOutputBytes) {
        await this.objectStore.release(result.outputObjectKey);
        throw new Error("The media result exceeds the output byte limit.");
      }
      return result;
    } finally {
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
      this.activeJobs.delete(job.id);
      await this.objectStore.release(job.sourceObjectKey);
    }
  }

  async kill(jobId: string): Promise<boolean> {
    const controller = this.activeJobs.get(jobId);
    if (!controller) {
      return false;
    }
    controller.abort();
    await this.adapter.kill(jobId);
    return true;
  }
}

export async function attachMediaWorker(
  queue: MediaQueueConsumer,
  worker: MediaWorker,
): Promise<void> {
  if (!worker.configured()) {
    throw new Error("No media worker adapter is configured.");
  }
  await queue.consume("media", async (job) => worker.process(job));
}

function mergeLimits(
  defaults: MediaResourcePolicy,
  overrides: Partial<MediaResourcePolicy>,
): MediaResourcePolicy {
  return {
    maxWallTimeMs: overrides.maxWallTimeMs ?? defaults.maxWallTimeMs,
    maxMemoryMiB: overrides.maxMemoryMiB ?? defaults.maxMemoryMiB,
    maxInputBytes: overrides.maxInputBytes ?? defaults.maxInputBytes,
    maxInputPixels: overrides.maxInputPixels ?? defaults.maxInputPixels,
    maxFrames: overrides.maxFrames ?? defaults.maxFrames,
    maxOutputBytes: overrides.maxOutputBytes ?? defaults.maxOutputBytes,
    maxFlashHz: overrides.maxFlashHz ?? defaults.maxFlashHz,
  };
}
