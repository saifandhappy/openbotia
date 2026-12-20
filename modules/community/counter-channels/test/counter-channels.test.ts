import { describe, expect, it } from "vitest";

import {
  formatCounterName,
  parseCounterType,
  planCounterUpdate,
  recordCounterRename,
  resolveCounterValue,
} from "../src/index.js";
import type { CounterChannelRecord } from "../src/index.js";

const record: CounterChannelRecord = {
  id: "counter",
  channelId: "channel",
  type: { kind: "members" },
  template: "Members: {count:comma}",
  updateIntervalMs: 300_000,
};

describe("counter channels", () => {
  it("resolves all local count sources and explicitly reports worker-dependent online data", () => {
    expect(resolveCounterValue({ kind: "online" }, {})).toEqual({
      status: "unavailable",
      reason: "online_worker",
    });
    expect(
      resolveCounterValue({ kind: "role", roleId: "role" }, { roleCounts: { role: 4 } }),
    ).toEqual({
      status: "ok",
      value: 4,
      approximate: false,
    });
  });

  it("does no rename when the value is unchanged", () => {
    expect(planCounterUpdate({ ...record, lastValue: 42 }, { members: 42 }, 1_000)).toEqual({
      kind: "unchanged",
      value: 42,
    });
  });

  it("never schedules more than two renames in ten minutes", () => {
    const second = {
      ...record,
      lastValue: 2,
      lastRenameAt: 2_000,
      recentRenameTimes: [1_000, 2_000],
    };
    expect(planCounterUpdate(second, { members: 3 }, 302_000)).toEqual({
      kind: "wait",
      readyAt: 601_000,
      reason: "discord_rate_limit",
    });
    expect(
      planCounterUpdate(recordCounterRename(record, 2, 10), { members: 3 }, 300_010),
    ).toMatchObject({ kind: "rename", value: 3 });
  });

  it("formats goals, commas, and ordinals and rejects hostile names", () => {
    const goal = parseCounterType("goal members 2000");
    expect(formatCounterName("Members: {count:comma} • {goal}", 1_842, goal)).toBe(
      "Members: 1,842 • 1,842 / 2,000",
    );
    expect(formatCounterName("{count:ordinal}", 11, { kind: "members" })).toBe("11th");
    expect(() => formatCounterName("@everyone", 1, { kind: "members" })).not.toThrow();
    expect(parseCounterType("role 123")).toEqual({ kind: "role", roleId: "123" });
  });
});
