import { describe, expect, it } from "vitest";

import {
  ActivityAccumulator,
  FixedWindowRateLimiter,
  VoiceSessionTracker,
  buildActivityReport,
  rollupHourlyToDaily,
} from "../src/index.js";

describe("activity statistics", () => {
  it("counts scripted messages and excludes opted-out members only from member rankings", () => {
    const accumulator = new ActivityAccumulator();
    const at = new Date("2026-01-10T10:15:00.000Z");
    accumulator.recordMessage({
      botId: "bot",
      guildId: "1",
      memberId: "2",
      channelId: "3",
      at,
    });
    accumulator.recordMessage({
      botId: "bot",
      guildId: "1",
      memberId: "4",
      channelId: "3",
      at,
      memberOptedOut: true,
    });
    accumulator.recordMessage({
      botId: "bot",
      guildId: "1",
      memberId: "5",
      channelId: "3",
      at,
      isBot: true,
    });

    const report = buildActivityReport(accumulator.flush());
    expect(report.messages).toBe(2);
    expect(report.memberRanking).toEqual([{ memberId: "2", messages: 1, voiceSeconds: 0 }]);
  });

  it("preserves totals through rollup and closes stale voice sessions at the last heartbeat", () => {
    const accumulator = new ActivityAccumulator();
    accumulator.recordVoice({
      botId: "bot",
      guildId: "1",
      memberId: "2",
      channelId: "3",
      startedAt: new Date("2026-01-10T10:15:00.000Z"),
      endedAt: new Date("2026-01-10T10:16:30.000Z"),
    });
    accumulator.recordVoice({
      botId: "bot",
      guildId: "1",
      memberId: "2",
      channelId: "4",
      startedAt: new Date("2026-01-10T11:00:00.000Z"),
      endedAt: new Date("2026-01-10T11:00:30.000Z"),
    });
    const hourly = accumulator.flush();
    const daily = rollupHourlyToDaily(hourly);
    expect(buildActivityReport(hourly).voiceSeconds).toBe(120);
    expect(buildActivityReport(daily).voiceSeconds).toBe(120);

    const sessions = new VoiceSessionTracker();
    sessions.open({
      id: "voice-1",
      botId: "bot",
      guildId: "1",
      memberId: "2",
      channelId: "3",
      startedAt: new Date("2026-01-10T12:00:00.000Z"),
    });
    sessions.heartbeat("voice-1", new Date("2026-01-10T12:02:00.000Z"));
    const closed = sessions.closeAfterRestart("voice-1");
    expect(closed?.endedAt.toISOString()).toBe("2026-01-10T12:02:00.000Z");
  });

  it("splits a voice session across UTC hourly rows", () => {
    const accumulator = new ActivityAccumulator();
    accumulator.recordVoice({
      botId: "bot",
      guildId: "guild",
      memberId: "member",
      channelId: "channel",
      startedAt: new Date("2026-01-10T10:59:30.000Z"),
      endedAt: new Date("2026-01-10T11:00:30.000Z"),
    });
    const report = accumulator.flush();
    expect(
      report
        .filter((row) => row.scope === "channel")
        .map((row) => [row.bucketStart.getUTCHours(), row.voiceSeconds]),
    ).toEqual([
      [10, 30],
      [11, 30],
    ]);
  });

  it("limits report requests in a fixed deterministic window", () => {
    const limiter = new FixedWindowRateLimiter(2, 1_000);
    expect(limiter.consume("member", 0).allowed).toBe(true);
    expect(limiter.consume("member", 1).allowed).toBe(true);
    expect(limiter.consume("member", 2)).toEqual({ allowed: false, retryAfterMs: 998 });
    expect(limiter.consume("member", 1_000).allowed).toBe(true);
  });
});
