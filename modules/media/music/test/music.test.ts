import { describe, expect, it } from "vitest";

import {
  castSkipVote,
  enqueueTrack,
  musicConfigured,
  newMusicPlayer,
  providerSourceAllowed,
  setVolume,
  shouldLeavePlayer,
  skipTrack,
  type LavalinkAdapter,
  type MusicSourceProvider,
} from "../src/index.js";

const track = (id: string, addedBy = "member") => ({
  id,
  title: id,
  author: "artist",
  uri: `https://cdn.example.test/${id}.mp3`,
  durationMs: 60_000,
  addedBy,
  source: "direct",
});

describe("music", () => {
  it("does not claim a Lavalink node without its address and password", () => {
    const adapter: LavalinkAdapter = {
      descriptor: {
        name: "lavalink",
        kind: "audio-node",
        terms: "self-hosted",
        requirements: ["address", "password"],
      },
      nodes: () => [
        {
          name: "node",
          address: "",
          healthy: true,
          maxPlayers: 10,
        },
      ],
      configured: () => true,
      play: async () => undefined,
      pause: async () => undefined,
      resume: async () => undefined,
      seek: async () => undefined,
      setVolume: async () => undefined,
      stop: async () => undefined,
    };
    expect(musicConfigured(adapter, true)).toBe(false);
  });

  it("queues, advances, loops, and caps volume", () => {
    let player = newMusicPlayer("guild");
    player = enqueueTrack(player, track("one"), false);
    player = enqueueTrack(player, track("two"), false);
    player = enqueueTrack(player, track("urgent"), true);
    expect(player.current?.id).toBe("one");
    expect(player.queue.map((item) => item.id)).toEqual(["urgent", "two"]);
    player = skipTrack(player);
    expect(player.current?.id).toBe("urgent");
    player = { ...player, loop: "queue" };
    player = skipTrack(player);
    expect(player.queue.at(-1)?.id).toBe("urgent");
    expect(setVolume(player, 150).volume).toBe(150);
    expect(() => setVolume(player, 151)).toThrow(/Volume/);
  });

  it("requires listeners for skip votes and leaves only after an idle timeout", () => {
    let player = enqueueTrack(newMusicPlayer("guild"), track("one", "requester"), false);
    player = {
      ...player,
      listeners: ["requester", "listener-a", "listener-b"],
    };
    const first = castSkipVote(player, "listener-a");
    expect(first.skipped).toBe(false);
    expect(first.required).toBe(2);
    expect(castSkipVote(first.state, "listener-b").skipped).toBe(true);
    expect(() => castSkipVote(player, "outsider")).toThrow(/listeners/);
    expect(shouldLeavePlayer({ ...player, listeners: [] }, 299_999)).toBe(false);
    expect(shouldLeavePlayer({ ...player, listeners: [] }, 300_000)).toBe(true);
  });

  it("never enables unofficial sources or claims a missing provider is configured", () => {
    const unofficial: MusicSourceProvider = {
      descriptor: {
        name: "video-test",
        kind: "music-source",
        terms: "unofficial",
        requirements: [],
        rateLimitPerMinute: 10,
      },
      configured: () => true,
      resolve: async () => [],
    };
    expect(providerSourceAllowed(unofficial, true).allowed).toBe(false);
    const missing: MusicSourceProvider = {
      ...unofficial,
      descriptor: {
        ...unofficial.descriptor,
        name: "official",
        terms: "official-api",
        requirements: ["api_key"],
      },
      configured: () => false,
    };
    expect(providerSourceAllowed(missing, true)).toMatchObject({
      configured: false,
      allowed: false,
    });
  });
});
