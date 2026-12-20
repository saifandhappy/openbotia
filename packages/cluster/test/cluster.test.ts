import { describe, expect, it } from "vitest";

import {
  loadShardWorkerConfig,
  planStagedRollout,
  shardForGuild,
  shardIdsForWorker,
  stableCanaryWorkerIds,
} from "../src/index.js";

describe("cluster shard assignment", () => {
  it("assigns every shard exactly once in contiguous worker ranges", () => {
    const assignments = Array.from({ length: 3 }, (_, workerIndex) =>
      shardIdsForWorker(8, 3, workerIndex),
    );

    expect(assignments).toEqual([
      [0, 1],
      [2, 3, 4],
      [5, 6, 7],
    ]);
    expect(assignments.flat()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("loads safe defaults and rejects invalid worker configuration", () => {
    expect(loadShardWorkerConfig({})).toEqual({
      enabled: false,
      shardCount: 1,
      workerCount: 1,
      workerIndex: 0,
      shardIds: [0],
    });
    expect(() =>
      loadShardWorkerConfig({
        OPENBOTIA_SHARD_COUNT: "4",
        OPENBOTIA_SHARD_WORKER_COUNT: "5",
      }),
    ).toThrow("cannot exceed");
  });

  it("derives a worker index from its StatefulSet hostname", () => {
    expect(
      loadShardWorkerConfig({
        OPENBOTIA_CLUSTER_ENABLED: "true",
        OPENBOTIA_SHARD_COUNT: "12",
        OPENBOTIA_SHARD_WORKER_COUNT: "3",
        HOSTNAME: "openbotia-bot-2",
      }),
    ).toMatchObject({
      workerIndex: 2,
      shardIds: [8, 9, 10, 11],
    });
  });

  it("uses Discord's guild-to-shard formula", () => {
    const guildId = "197038439483310086";
    expect(shardForGuild(guildId, 16)).toBe(Number((BigInt(guildId) >> 22n) % 16n));
  });
});

describe("cluster rollout planning", () => {
  it("turns a staged rollout into monotonically decreasing partitions", () => {
    expect(planStagedRollout(8, 1, 3)).toEqual([
      { updatedWorkers: 1, partition: 7 },
      { updatedWorkers: 4, partition: 4 },
      { updatedWorkers: 7, partition: 1 },
      { updatedWorkers: 8, partition: 0 },
    ]);
    expect(stableCanaryWorkerIds(8, 2)).toEqual([6, 7]);
  });
});
