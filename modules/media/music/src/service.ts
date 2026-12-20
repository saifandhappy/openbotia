import { createHash } from "node:crypto";

export type MusicTerms = "self-hosted" | "official-api" | "public-feed" | "direct" | "unofficial";
export type LoopMode = "off" | "track" | "queue";

export interface LavalinkNode {
  name: string;
  address: string;
  password?: string;
  healthy: boolean;
  maxPlayers: number;
}

export interface LavalinkAdapter {
  readonly descriptor: {
    name: string;
    kind: "audio-node";
    terms: "self-hosted";
    requirements: readonly ["address", "password"];
  };
  nodes(): readonly LavalinkNode[];
  configured(): boolean;
  play(guildId: string, nodeName: string, track: MusicTrack): Promise<void>;
  pause(guildId: string): Promise<void>;
  resume(guildId: string): Promise<void>;
  seek(guildId: string, positionMs: number): Promise<void>;
  setVolume(guildId: string, volume: number): Promise<void>;
  stop(guildId: string): Promise<void>;
}

export interface MusicSourceProvider {
  readonly descriptor: {
    name: string;
    kind: "music-source";
    terms: MusicTerms;
    requirements: readonly string[];
    rateLimitPerMinute: number;
  };
  configured(): boolean;
  resolve(query: string): Promise<readonly MusicTrack[]>;
}

export interface LyricsProvider {
  readonly descriptor: {
    name: string;
    kind: "lyrics";
    terms: "official-api";
    requirements: readonly ["api_key", "licence"];
  };
  configured(): boolean;
  find(track: MusicTrack): Promise<{ text: string; attribution: string } | undefined>;
}

export interface MusicTrack {
  id: string;
  title: string;
  author: string;
  uri: string;
  durationMs: number;
  addedBy: string;
  source: string;
}

export interface MusicPlayerState {
  guildId: string;
  queue: readonly MusicTrack[];
  current?: MusicTrack;
  history: readonly MusicTrack[];
  positionMs: number;
  volume: number;
  paused: boolean;
  loop: LoopMode;
  stayConnected: boolean;
  listeners: readonly string[];
  skipVoters: readonly string[];
}

export interface MusicPolicy {
  maxQueue: number;
  maxTrackLengthMs: number;
  skipVoteRatio: number;
  defaultVolume: number;
  allowStayConnected: boolean;
}
const DEFAULT_POLICY: MusicPolicy = {
  maxQueue: 250,
  maxTrackLengthMs: 3 * 60 * 60_000,
  skipVoteRatio: 0.5,
  defaultVolume: 100,
  allowStayConnected: false,
};

export function musicConfigured(
  adapter: LavalinkAdapter | undefined,
  policyAllow: boolean,
): boolean {
  return (
    policyAllow &&
    adapter !== undefined &&
    adapter.configured() &&
    adapter
      .nodes()
      .some(
        (node) =>
          node.healthy &&
          node.maxPlayers > 0 &&
          node.address.trim().length > 0 &&
          (node.password?.trim().length ?? 0) > 0,
      )
  );
}

export function providerSourceAllowed(
  provider: MusicSourceProvider,
  allowOperatorServices: boolean,
): { allowed: boolean; configured: boolean; reason?: string } {
  if (provider.descriptor.terms === "unofficial") {
    return {
      allowed: false,
      configured: provider.configured(),
      reason: "Unofficial music providers are not available in the core module.",
    };
  }
  if (provider.descriptor.terms === "official-api" && !allowOperatorServices) {
    return {
      allowed: false,
      configured: provider.configured(),
      reason: "The operator has not approved this official music source.",
    };
  }
  if (!provider.configured()) {
    return {
      allowed: false,
      configured: false,
      reason: "Provider requirements are missing.",
    };
  }
  return { allowed: true, configured: true };
}

export function newMusicPlayer(guildId: string, policy?: Partial<MusicPolicy>): MusicPlayerState {
  const settings = { ...DEFAULT_POLICY, ...policy };
  return {
    guildId,
    queue: [],
    history: [],
    positionMs: 0,
    volume: settings.defaultVolume,
    paused: false,
    loop: "off",
    stayConnected: false,
    listeners: [],
    skipVoters: [],
  };
}

export function enqueueTrack(
  state: MusicPlayerState,
  track: MusicTrack,
  front: boolean,
  policy?: Partial<MusicPolicy>,
): MusicPlayerState {
  const settings = { ...DEFAULT_POLICY, ...policy };
  if (track.durationMs < 1 || track.durationMs > settings.maxTrackLengthMs) {
    throw new Error("The track exceeds the configured length limit.");
  }
  if (state.queue.length + (state.current ? 1 : 0) >= settings.maxQueue) {
    throw new Error("The music queue is full.");
  }
  const next = clonePlayer(state);
  if (!next.current) {
    next.current = { ...track };
  } else if (front) {
    next.queue = [{ ...track }, ...next.queue];
  } else {
    next.queue = [...next.queue, { ...track }];
  }
  return next;
}

export function skipTrack(state: MusicPlayerState, respectLoop = true): MusicPlayerState {
  const next = clonePlayer(state);
  if (next.current && respectLoop && next.loop === "track") {
    next.positionMs = 0;
    next.skipVoters = [];
    return next;
  }
  if (next.current) {
    next.history = [...next.history.slice(-49), { ...next.current }];
    if (respectLoop && next.loop === "queue") {
      next.queue = [...next.queue, { ...next.current }];
    }
  }
  const [current, ...rest] = next.queue;
  if (current) {
    next.current = { ...current };
  } else {
    delete next.current;
  }
  next.queue = rest;
  next.positionMs = 0;
  next.skipVoters = [];
  next.paused = false;
  return next;
}

export function moveQueueItem(state: MusicPlayerState, from: number, to: number): MusicPlayerState {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= state.queue.length ||
    to >= state.queue.length
  ) {
    throw new Error("Queue position is outside the queue.");
  }
  const queue = state.queue.map((track) => ({ ...track }));
  const [track] = queue.splice(from, 1);
  queue.splice(to, 0, track!);
  return { ...clonePlayer(state), queue };
}

export function shuffleQueue(state: MusicPlayerState, seed: string): MusicPlayerState {
  const queue = state.queue.map((track) => ({ ...track }));
  for (let index = queue.length - 1; index > 0; index -= 1) {
    const hash = createHash("sha256").update(`${seed}:${index}`).digest().readUInt32BE(0);
    const swap = hash % (index + 1);
    [queue[index], queue[swap]] = [queue[swap]!, queue[index]!];
  }
  return { ...clonePlayer(state), queue, skipVoters: [] };
}

export function castSkipVote(
  state: MusicPlayerState,
  memberId: string,
  policy?: Partial<MusicPolicy>,
): { state: MusicPlayerState; skipped: boolean; votes: number; required: number } {
  const settings = { ...DEFAULT_POLICY, ...policy };
  if (!state.listeners.includes(memberId)) {
    throw new Error("Only current listeners may vote to skip.");
  }
  if (!state.skipVoters.includes(memberId)) {
    state = { ...clonePlayer(state), skipVoters: [...state.skipVoters, memberId] };
  }
  const eligible = new Set(state.listeners);
  const required = Math.max(1, Math.ceil(eligible.size * settings.skipVoteRatio));
  const skipped = state.skipVoters.filter((voter) => eligible.has(voter)).length >= required;
  return {
    state: skipped ? skipTrack(state) : state,
    skipped,
    votes: state.skipVoters.filter((voter) => eligible.has(voter)).length,
    required,
  };
}

export function setVolume(state: MusicPlayerState, volume: number): MusicPlayerState {
  if (!Number.isInteger(volume) || volume < 0 || volume > 150) {
    throw new Error("Volume must be between 0 and 150.");
  }
  return { ...clonePlayer(state), volume };
}

export function shouldLeavePlayer(
  state: MusicPlayerState,
  idleMs: number,
  idleTimeoutMs = 5 * 60_000,
): boolean {
  return idleMs >= idleTimeoutMs && !state.stayConnected && state.listeners.length === 0;
}

function clonePlayer(state: MusicPlayerState): MusicPlayerState {
  const clone: MusicPlayerState = {
    ...state,
    queue: state.queue.map((track) => ({ ...track })),
    history: state.history.map((track) => ({ ...track })),
    listeners: [...state.listeners],
    skipVoters: [...state.skipVoters],
  };
  if (state.current) {
    clone.current = { ...state.current };
  } else {
    delete clone.current;
  }
  return clone;
}
