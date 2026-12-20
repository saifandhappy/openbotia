import { CommandInputError } from "./errors.js";

const UNIT_IN_MILLISECONDS = {
  w: 7 * 24 * 60 * 60 * 1_000,
  d: 24 * 60 * 60 * 1_000,
  h: 60 * 60 * 1_000,
  m: 60 * 1_000,
  s: 1_000,
} as const;

export function parseDuration(value: string): number {
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0) {
    throw new CommandInputError("A duration is required.", "duration");
  }

  let cursor = 0;
  let total = 0;
  const pattern = /(\d+(?:\.\d+)?)\s*([wdhms])/gy;

  while (cursor < normalized.length) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(normalized);
    if (!match) {
      throw new CommandInputError(`Invalid duration "${value}".`, "duration");
    }

    const amount = Number(match[1]);
    const unit = match[2] as keyof typeof UNIT_IN_MILLISECONDS;
    total += amount * UNIT_IN_MILLISECONDS[unit];
    cursor = pattern.lastIndex;
  }

  if (!Number.isSafeInteger(total) || total <= 0) {
    throw new CommandInputError(`Invalid duration "${value}".`, "duration");
  }

  return total;
}
