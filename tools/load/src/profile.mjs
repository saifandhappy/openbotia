import { readFile } from "node:fs/promises";

const INTEGER_FIELDS = [
  "shards",
  "workers",
  "guilds",
  "concurrency",
  "maxQueueDepth",
  "commandEvery",
  "requestTimeoutMs",
];

export async function loadProfile(path) {
  return validateProfile(JSON.parse(await readFile(path, "utf8")), path);
}

export function validateProfile(value, source = "profile") {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${source}: profile must be a JSON object.`);
  }
  if (value.schemaVersion !== 1) {
    throw new Error(`${source}: schemaVersion must be 1.`);
  }
  if (typeof value.name !== "string" || value.name.trim() === "") {
    throw new Error(`${source}: name is required.`);
  }

  for (const field of ["durationSeconds", "eventsPerSecond"]) {
    if (!Number.isFinite(value[field]) || value[field] <= 0) {
      throw new Error(`${source}: ${field} must be a positive number.`);
    }
  }
  for (const field of INTEGER_FIELDS) {
    if (!Number.isSafeInteger(value[field]) || value[field] <= 0) {
      throw new Error(`${source}: ${field} must be a positive integer.`);
    }
  }
  if (value.workers > value.shards) {
    throw new Error(`${source}: workers cannot exceed shards.`);
  }

  const thresholds = value.thresholds;
  if (!thresholds || typeof thresholds !== "object") {
    throw new Error(`${source}: thresholds is required.`);
  }
  for (const field of [
    "maxCommandP95Ms",
    "maxEventP99Ms",
    "maxDroppedEvents",
    "maxDropRate",
    "minThroughputRatio",
    "maxBacklog",
  ]) {
    if (!Number.isFinite(thresholds[field]) || thresholds[field] < 0) {
      throw new Error(`${source}: thresholds.${field} must be non-negative.`);
    }
  }
  if (thresholds.minThroughputRatio > 1 || thresholds.maxDropRate > 1) {
    throw new Error(`${source}: ratio thresholds cannot exceed 1.`);
  }

  return Object.freeze({
    ...value,
    thresholds: Object.freeze({ ...thresholds }),
  });
}
