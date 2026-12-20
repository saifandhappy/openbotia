import { readFile } from "node:fs/promises";

export async function loadReplayEvents(path) {
  const lines = (await readFile(path, "utf8"))
    .replaceAll("\r\n", "\n")
    .split("\n")
    .filter((line) => line.trim().length > 0);
  if (lines.length === 0) {
    throw new Error(`Replay file is empty: ${path}`);
  }

  return lines.map((line, index) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch (error) {
      throw new Error(`Replay line ${index + 1} is not valid JSON: ${error.message}`, {
        cause: error,
      });
    }
    validateEvent(event, `Replay line ${index + 1}`);
    return event;
  });
}

export function createGeneratedEvent(sequence, profile) {
  const command = sequence % profile.commandEvery === 0;
  const guildIndex = sequence % profile.guilds;
  const shardId = guildIndex % profile.shards;
  return {
    schemaVersion: 1,
    sequence,
    kind: command ? "command" : sequence % 31 === 0 ? "memberJoin" : "messageCreate",
    shardId,
    guildId: String(1_000_000_000_000_000_000n + BigInt(guildIndex)),
    channelId: String(2_000_000_000_000_000_000n + BigInt(sequence % 1000)),
    occurredAt: new Date(Date.now()).toISOString(),
    ...(command
      ? {
          command: sequence % 2 === 0 ? "info ping" : "info version",
          transport: "slash",
        }
      : {}),
  };
}

export function eventFactory(profile, replayEvents) {
  if (!replayEvents || replayEvents.length === 0) {
    return (sequence) => createGeneratedEvent(sequence, profile);
  }
  return (sequence) => ({
    ...replayEvents[sequence % replayEvents.length],
    sequence,
    shardId: replayEvents[sequence % replayEvents.length].shardId % profile.shards,
  });
}

function validateEvent(event, source) {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new Error(`${source}: event must be an object.`);
  }
  if (typeof event.kind !== "string" || !event.kind) {
    throw new Error(`${source}: event.kind is required.`);
  }
  if (!Number.isSafeInteger(event.shardId) || event.shardId < 0) {
    throw new Error(`${source}: event.shardId must be a non-negative integer.`);
  }
}
