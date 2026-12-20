export interface RolloutStep {
  readonly updatedWorkers: number;
  readonly partition: number;
}

export function planStagedRollout(
  workerCount: number,
  canaryWorkers: number,
  batchSize: number,
): readonly RolloutStep[] {
  validatePositiveInteger("workerCount", workerCount);
  validatePositiveInteger("canaryWorkers", canaryWorkers);
  validatePositiveInteger("batchSize", batchSize);

  if (canaryWorkers > workerCount) {
    throw new Error("canaryWorkers cannot exceed workerCount.");
  }

  const updated = [canaryWorkers];
  while (updated[updated.length - 1]! < workerCount) {
    updated.push(Math.min(workerCount, updated[updated.length - 1]! + batchSize));
  }

  return updated.map((updatedWorkers) => ({
    updatedWorkers,
    partition: workerCount - updatedWorkers,
  }));
}

export function stableCanaryWorkerIds(
  workerCount: number,
  canaryWorkers: number,
): readonly number[] {
  validatePositiveInteger("workerCount", workerCount);
  validatePositiveInteger("canaryWorkers", canaryWorkers);
  if (canaryWorkers > workerCount) {
    throw new Error("canaryWorkers cannot exceed workerCount.");
  }
  const firstCanary = workerCount - canaryWorkers;
  return Array.from({ length: canaryWorkers }, (_, index) => firstCanary + index);
}

function validatePositiveInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
}
