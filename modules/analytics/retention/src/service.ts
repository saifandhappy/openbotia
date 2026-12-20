export interface RetentionJoin {
  id: string;
  memberId: string;
  joinedAt: Date;
  source?: string;
  verifiedAt?: Date;
  firstMessageAt?: Date;
  leftAt?: Date;
  lastActiveAt?: Date;
  isBot?: boolean;
  removedByAntiraid?: boolean;
}

export interface RetentionMetric {
  count: number;
  percentage?: number;
}

export interface RetentionSummary {
  joined: number;
  excludedRaidJoins: number;
  verified: RetentionMetric;
  activated24h: RetentionMetric;
  activated7d: RetentionMetric;
  retained1d: RetentionMetric;
  retained7d: RetentionMetric;
  retained30d: RetentionMetric;
  engaged: RetentionMetric;
  leftQuickly: RetentionMetric;
  medianSecondsToFirstMessage?: number;
}

export interface RetentionReport {
  summary: RetentionSummary;
  cohorts: readonly {
    week: string;
    joined: number;
    activated7d: RetentionMetric;
    retained7d: RetentionMetric;
  }[];
  sources: readonly { source: string; joined: number; activated7d: RetentionMetric }[];
}
const DAY = 86_400_000;

export function mondayWeek(value: Date): string {
  const date = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

export function retentionSummary(joins: readonly RetentionJoin[], asOf: Date): RetentionSummary {
  const eligible = joins.filter((join) => !join.isBot && !join.removedByAntiraid);
  const excludedRaidJoins = joins.filter((join) => join.removedByAntiraid).length;
  const total = eligible.length;
  const verified = eligible.filter((join) => join.verifiedAt !== undefined).length;
  const matured24hJoins = eligible.filter(
    (join) => asOf.getTime() - join.joinedAt.getTime() >= DAY,
  );
  const matured7dJoins = eligible.filter(
    (join) => asOf.getTime() - join.joinedAt.getTime() >= 7 * DAY,
  );
  const matured30dJoins = eligible.filter(
    (join) => asOf.getTime() - join.joinedAt.getTime() >= 30 * DAY,
  );
  const activated24h = matured24hJoins.filter(
    (join) =>
      elapsed(join.joinedAt, join.firstMessageAt) !== undefined &&
      (elapsed(join.joinedAt, join.firstMessageAt) ?? Number.POSITIVE_INFINITY) <= DAY,
  ).length;
  const activated7d = matured7dJoins.filter(
    (join) =>
      elapsed(join.joinedAt, join.firstMessageAt) !== undefined &&
      (elapsed(join.joinedAt, join.firstMessageAt) ?? Number.POSITIVE_INFINITY) <= 7 * DAY,
  ).length;
  const retained1d = retainedAfter(eligible, DAY, asOf);
  const retained7d = retainedAfter(eligible, 7 * DAY, asOf);
  const retained30d = retainedAfter(eligible, 30 * DAY, asOf);
  const engaged = eligible.filter(
    (join) =>
      !join.leftAt &&
      join.lastActiveAt !== undefined &&
      asOf.getTime() - join.lastActiveAt.getTime() <= 7 * DAY,
  ).length;
  const leftQuickly = eligible.filter(
    (join) =>
      join.leftAt !== undefined && join.leftAt.getTime() - join.joinedAt.getTime() <= 600_000,
  ).length;
  const firstMessageDelays = eligible
    .map((join) => elapsed(join.joinedAt, join.firstMessageAt))
    .filter((value): value is number => value !== undefined && value >= 0)
    .sort((a, b) => a - b);

  const summary: RetentionSummary = {
    joined: total,
    excludedRaidJoins,
    verified: metric(verified, total),
    activated24h: metric(activated24h, matured24hJoins.length),
    activated7d: metric(activated7d, matured7dJoins.length),
    retained1d: metric(retained1d, matured24hJoins.length),
    retained7d: metric(retained7d, matured7dJoins.length),
    retained30d: metric(retained30d, matured30dJoins.length),
    engaged: metric(engaged, total),
    leftQuickly: metric(leftQuickly, total),
  };
  const medianSecondsToFirstMessage = medianSeconds(firstMessageDelays);
  if (medianSecondsToFirstMessage !== undefined) {
    summary.medianSecondsToFirstMessage = medianSecondsToFirstMessage;
  }
  return summary;
}

export function buildRetentionReport(joins: readonly RetentionJoin[], asOf: Date): RetentionReport {
  const cohortMap = new Map<string, RetentionJoin[]>();
  const sourceMap = new Map<string, RetentionJoin[]>();
  for (const join of joins.filter((item) => !item.isBot && !item.removedByAntiraid)) {
    const week = mondayWeek(join.joinedAt);
    cohortMap.set(week, [...(cohortMap.get(week) ?? []), join]);
    const source = join.source ?? "unknown";
    sourceMap.set(source, [...(sourceMap.get(source) ?? []), join]);
  }

  const cohorts = [...cohortMap.entries()]
    .map(([week, items]) => {
      const summary = retentionSummary(items, asOf);
      return {
        week,
        joined: summary.joined,
        activated7d: summary.activated7d,
        retained7d: summary.retained7d,
      };
    })
    .sort((a, b) => a.week.localeCompare(b.week));
  const sources = [...sourceMap.entries()]
    .map(([source, items]) => {
      const summary = retentionSummary(items, asOf);
      return { source, joined: summary.joined, activated7d: summary.activated7d };
    })
    .sort(
      (a, b) =>
        (b.activated7d.percentage ?? 0) - (a.activated7d.percentage ?? 0) ||
        b.joined - a.joined ||
        a.source.localeCompare(b.source),
    );
  return { summary: retentionSummary(joins, asOf), cohorts, sources };
}

export function retentionDigest(
  current: RetentionSummary,
  previous?: RetentionSummary,
): { headline: string; changes: readonly string[]; observation: string } {
  const currentRate = current.activated7d.percentage ?? 0;
  const previousRate = previous?.activated7d.percentage ?? currentRate;
  const delta = currentRate - previousRate;
  let observation = "New-member activity is steady.";
  if (current.joined < 10) {
    observation = "The cohort is small, so counts are shown without percentages.";
  } else if (delta >= 5) {
    observation = "More new members began talking than in the previous period.";
  } else if (delta <= -5) {
    observation = "Fewer new members began talking than in the previous period.";
  }
  return {
    headline: `${current.joined} joined; ${current.activated7d.count} sent a first message within seven days.`,
    changes: [
      `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} percentage points in seven-day activation.`,
    ],
    observation,
  };
}

function retainedAfter(joins: readonly RetentionJoin[], delay: number, asOf: Date): number {
  return joins.filter((join) => {
    const threshold = join.joinedAt.getTime() + delay;
    return threshold <= asOf.getTime() && (!join.leftAt || join.leftAt.getTime() > threshold);
  }).length;
}

function metric(count: number, total: number): RetentionMetric {
  const result: RetentionMetric = { count };
  if (total >= 10) {
    result.percentage = (count / total) * 100;
  }
  return result;
}

function elapsed(from: Date, to: Date | undefined): number | undefined {
  return to ? to.getTime() - from.getTime() : undefined;
}

function medianSeconds(values: readonly number[]): number | undefined {
  if (values.length === 0) {
    return undefined;
  }
  const middle = Math.floor(values.length / 2);
  if (values.length % 2 === 1) {
    return values[middle]! / 1_000;
  }
  return (values[middle - 1]! + values[middle]!) / 2_000;
}
