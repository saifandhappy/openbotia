const DEFAULT_SHARD_COUNT = 1;

export interface ShardWorkerConfig {
  readonly enabled: boolean;
  readonly shardCount: number;
  readonly workerCount: number;
  readonly workerIndex: number;
  readonly shardIds: readonly number[];
}

type Environment = Readonly<Record<string, string | undefined>>;

export function shardIdsForWorker(
  shardCount: number,
  workerCount: number,
  workerIndex: number,
): readonly number[] {
  validateInteger("shardCount", shardCount, 1);
  validateInteger("workerCount", workerCount, 1);
  validateInteger("workerIndex", workerIndex, 0);

  if (workerCount > shardCount) {
    throw new Error(`workerCount (${workerCount}) cannot exceed shardCount (${shardCount}).`);
  }
  if (workerIndex >= workerCount) {
    throw new Error(`workerIndex (${workerIndex}) must be less than workerCount (${workerCount}).`);
  }

  const start = Math.floor((shardCount * workerIndex) / workerCount);
  const end = Math.floor((shardCount * (workerIndex + 1)) / workerCount);
  return Array.from({ length: end - start }, (_, offset) => start + offset);
}

export function shardForGuild(guildId: string, shardCount: number): number {
  validateInteger("shardCount", shardCount, 1);
  if (!/^\d+$/u.test(guildId)) {
    throw new Error("guildId must be an unsigned decimal Discord snowflake.");
  }
  return Number((BigInt(guildId) >> 22n) % BigInt(shardCount));
}

export function loadShardWorkerConfig(
  environment: Environment = runtimeEnvironment(),
): ShardWorkerConfig {
  const explicitlyEnabled = readOptionalBoolean(environment["OPENBOTIA_CLUSTER_ENABLED"]);
  const shardCount = readInteger(
    environment,
    ["OPENBOTIA_SHARD_COUNT", "SHARD_COUNT"],
    "OPENBOTIA_SHARD_COUNT",
    DEFAULT_SHARD_COUNT,
    1,
  );
  const workerCount = readInteger(
    environment,
    ["OPENBOTIA_SHARD_WORKER_COUNT", "SHARD_WORKER_COUNT"],
    "OPENBOTIA_SHARD_WORKER_COUNT",
    1,
    1,
  );
  const enabled = explicitlyEnabled ?? workerCount > 1;
  const workerIndex = readWorkerIndex(environment, enabled);
  const shardIds = shardIdsForWorker(shardCount, workerCount, workerIndex);

  return Object.freeze({
    enabled,
    shardCount,
    workerCount,
    workerIndex,
    shardIds: Object.freeze([...shardIds]),
  });
}

function readWorkerIndex(environment: Environment, clusterEnabled: boolean): number {
  const explicit = ["OPENBOTIA_SHARD_WORKER_INDEX", "SHARD_WORKER_INDEX"]
    .map((name) => environment[name])
    .find((value) => value !== undefined);
  if (explicit !== undefined && explicit.trim() !== "") {
    const value = Number(explicit);
    validateInteger("OPENBOTIA_SHARD_WORKER_INDEX", value, 0);
    return value;
  }

  const hostname = environment["HOSTNAME"];
  const match = clusterEnabled ? hostname?.match(/-(\d+)$/u) : null;
  if (match?.[1]) {
    const value = Number(match[1]);
    validateInteger("StatefulSet ordinal", value, 0);
    return value;
  }
  return 0;
}

function readInteger(
  environment: Environment,
  names: readonly string[],
  label: string,
  fallback: number,
  minimum: number,
): number {
  const raw = names.map((name) => environment[name]).find((value) => value !== undefined);
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const value = Number(raw);
  validateInteger(label, value, minimum);
  return value;
}

function validateInteger(name: string, value: number, minimum: number): void {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new Error(`${name} must be an integer greater than or equal to ${minimum}.`);
  }
}

function readOptionalBoolean(raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  throw new Error("OPENBOTIA_CLUSTER_ENABLED must be 'true' or 'false'.");
}

function runtimeEnvironment(): Environment {
  return (
    (
      globalThis as typeof globalThis & {
        readonly process?: { readonly env?: Environment };
      }
    ).process?.env ?? {}
  );
}
