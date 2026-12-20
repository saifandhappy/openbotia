import { describe, expect, it } from "vitest";

import {
  MEDIA_DEFAULT_RESOURCE_POLICY,
  MediaWorker,
  type MediaWorkerJob,
  type SandboxedMediaAdapter,
} from "../src/index.js";

const job = (): MediaWorkerJob => ({
  id: "job",
  botId: "bot",
  guildId: "guild",
  requestedBy: "member",
  operation: "blur",
  sourceObjectKey: "incoming/source",
  animatedOutput: false,
  parameters: {},
  metadata: { bytes: 10, width: 10, height: 10 },
  limits: MEDIA_DEFAULT_RESOURCE_POLICY,
});

describe("media worker", () => {
  it("rejects hostile metadata before entering the sandbox", async () => {
    const adapter: SandboxedMediaAdapter = {
      descriptor: { name: "test", network: "disabled", supports: ["blur"] },
      run: async (input) => ({
        jobId: input.id,
        outputObjectKey: "output/result",
        contentType: "image/png",
        bytes: 1,
        width: 1,
        height: 1,
      }),
      kill: async () => undefined,
    };
    const worker = new MediaWorker(
      adapter,
      {},
      {
        claim: async () => "lease",
        release: async () => undefined,
      },
    );
    await expect(
      worker.process({
        ...job(),
        metadata: { bytes: 10, width: 10_000, height: 10_000 },
      }),
    ).rejects.toThrow(/pixel/);
  });

  it("terminates an over-time sandbox and refuses oversized output", async () => {
    let killed = false;
    const adapter: SandboxedMediaAdapter = {
      descriptor: { name: "test", network: "disabled", supports: ["blur"] },
      run: async (_input, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
      kill: async () => {
        killed = true;
      },
    };
    const worker = new MediaWorker(
      adapter,
      { maxWallTimeMs: 5, maxOutputBytes: 2 },
      {
        claim: async () => "lease",
        release: async () => undefined,
      },
    );
    await expect(worker.process(job())).rejects.toThrow(/time limit|aborted/);
    expect(killed).toBe(true);

    const outputAdapter: SandboxedMediaAdapter = {
      ...adapter,
      run: async (input) => ({
        jobId: input.id,
        outputObjectKey: "output/result",
        contentType: "image/png",
        bytes: 3,
        width: 1,
        height: 1,
      }),
    };
    await expect(
      new MediaWorker(
        outputAdapter,
        { maxOutputBytes: 2 },
        {
          claim: async () => "lease",
          release: async () => undefined,
        },
      ).process(job()),
    ).rejects.toThrow(/output/);
  });
});
