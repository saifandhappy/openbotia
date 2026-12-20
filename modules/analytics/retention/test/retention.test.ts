import { describe, expect, it } from "vitest";

import { buildRetentionReport, retentionDigest, type RetentionJoin } from "../src/index.js";

describe("retention insights", () => {
  it("computes activation, retention, median, cohorts, and excludes raid removals", () => {
    const start = Date.parse("2026-01-01T00:00:00.000Z");
    const joins: RetentionJoin[] = Array.from({ length: 10 }, (_, index) => ({
      id: String(index),
      memberId: String(index),
      joinedAt: new Date(start),
      firstMessageAt: new Date(start + (index + 1) * 60_000),
      lastActiveAt: new Date(start + 8 * 86_400_000),
      source: index < 5 ? "alpha" : "beta",
      ...(index === 0 ? { leftAt: new Date(start + 5 * 60_000) } : {}),
    }));
    joins.push({
      id: "raid",
      memberId: "raid",
      joinedAt: new Date(start),
      firstMessageAt: new Date(start + 1_000),
      source: "raid",
      removedByAntiraid: true,
    });

    const report = buildRetentionReport(joins, new Date(start + 8 * 86_400_000));
    expect(report.summary.joined).toBe(10);
    expect(report.summary.excludedRaidJoins).toBe(1);
    expect(report.summary.activated24h.count).toBe(10);
    expect(report.summary.leftQuickly.count).toBe(1);
    expect(report.summary.medianSecondsToFirstMessage).toBe(330);
    expect(report.cohorts[0]?.week).toBe("2025-12-29");
    expect(report.sources.map((source) => source.source)).toEqual(["alpha", "beta"]);
  });

  it("uses counts for small cohorts and emits deterministic digest observations", () => {
    const joinedAt = new Date("2026-01-01T00:00:00.000Z");
    const report = buildRetentionReport(
      [{ id: "1", memberId: "1", joinedAt }],
      new Date("2026-01-02T00:00:00.000Z"),
    );
    expect(report.summary.activated7d).toEqual({ count: 0 });
    expect(retentionDigest(report.summary).observation).toContain("small");
  });
});
