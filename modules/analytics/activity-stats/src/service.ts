export type ActivityScope = "member" | "channel";

export interface ActivityCounter {
  botId: string;
  guildId: string;
  bucketStart: Date;
  scope: ActivityScope;
  subjectId: string;
  channelId: string;
  messages: number;
  voiceSeconds: number;
}

export interface MessageActivity {
  botId: string;
  guildId: string;
  memberId: string;
  channelId: string;
  at: Date;
  isBot?: boolean;
  memberOptedOut?: boolean;
}

export interface VoiceActivity {
  botId: string;
  guildId: string;
  memberId: string;
  channelId: string;
  startedAt: Date;
  endedAt: Date;
  memberOptedOut?: boolean;
}

export interface VoiceSession {
  id: string;
  botId: string;
  guildId: string;
  memberId: string;
  channelId: string;
  startedAt: Date;
  lastSeenAt: Date;
}

export interface ActivityChartRequest {
  guildId: string;
  metric: "messages" | "voice";
  buckets: readonly { at: Date; value: number }[];
}

export interface ActivityChartQueue {
  enqueue(request: ActivityChartRequest): Promise<{ jobId: string }>;
}

export interface ActivityStatsService {
  enabled: boolean;
  report(): string;
  chart(request: ActivityChartRequest): Promise<{ jobId: string }>;
}

export function startOfUtcHour(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), value.getUTCHours()),
  );
}

export function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export class ActivityAccumulator {
  private readonly rows = new Map<string, ActivityCounter>();

  recordMessage(input: MessageActivity): void {
    if (input.isBot) {
      return;
    }
    this.increment(input, "channel", 1, 0);
    if (!input.memberOptedOut) {
      this.increment(input, "member", 1, 0);
    }
  }

  recordVoice(input: VoiceActivity): void {
    let segmentStart = input.startedAt.getTime();
    const endedAt = input.endedAt.getTime();
    while (segmentStart < endedAt) {
      const nextHour = Date.UTC(
        new Date(segmentStart).getUTCFullYear(),
        new Date(segmentStart).getUTCMonth(),
        new Date(segmentStart).getUTCDate(),
        new Date(segmentStart).getUTCHours() + 1,
      );
      const segmentEnd = Math.min(endedAt, nextHour);
      const seconds = Math.max(0, Math.floor((segmentEnd - segmentStart) / 1_000));
      if (seconds > 0) {
        const segment = {
          ...input,
          startedAt: new Date(segmentStart),
          endedAt: new Date(segmentEnd),
        };
        this.increment(segment, "channel", 0, seconds, new Date(segmentStart));
        if (!input.memberOptedOut) {
          this.increment(segment, "member", 0, seconds, new Date(segmentStart));
        }
      }
      segmentStart = segmentEnd;
    }
  }

  flush(): readonly ActivityCounter[] {
    const values = [...this.rows.values()].map(cloneCounter);
    this.rows.clear();
    return values;
  }

  private increment(
    input: MessageActivity | VoiceActivity,
    scope: ActivityScope,
    messages: number,
    voiceSeconds: number,
    bucketTime?: Date,
  ): void {
    const bucketStart = startOfUtcHour(bucketTime ?? ("at" in input ? input.at : input.endedAt));
    const subjectId = scope === "channel" ? input.channelId : input.memberId;
    const key = [
      input.botId,
      input.guildId,
      bucketStart.toISOString(),
      scope,
      subjectId,
      input.channelId,
    ].join(":");
    const current = this.rows.get(key);
    if (current) {
      current.messages += messages;
      current.voiceSeconds += voiceSeconds;
      return;
    }
    this.rows.set(key, {
      botId: input.botId,
      guildId: input.guildId,
      bucketStart,
      scope,
      subjectId,
      channelId: input.channelId,
      messages,
      voiceSeconds,
    });
  }
}

export class VoiceSessionTracker {
  private readonly sessions = new Map<string, VoiceSession>();

  open(input: Omit<VoiceSession, "lastSeenAt"> & { lastSeenAt?: Date }): VoiceSession {
    const session: VoiceSession = {
      ...input,
      startedAt: new Date(input.startedAt),
      lastSeenAt: new Date(input.lastSeenAt ?? input.startedAt),
    };
    this.sessions.set(input.id, session);
    return cloneSession(session);
  }

  heartbeat(id: string, at: Date): VoiceSession | undefined {
    const session = this.sessions.get(id);
    if (!session) {
      return undefined;
    }
    if (at.getTime() >= session.startedAt.getTime()) {
      session.lastSeenAt = new Date(Math.max(session.lastSeenAt.getTime(), at.getTime()));
    }
    return cloneSession(session);
  }

  closeAfterRestart(id: string): VoiceActivity | undefined {
    const session = this.sessions.get(id);
    if (!session) {
      return undefined;
    }
    this.sessions.delete(id);
    return {
      botId: session.botId,
      guildId: session.guildId,
      memberId: session.memberId,
      channelId: session.channelId,
      startedAt: new Date(session.startedAt),
      endedAt: new Date(session.lastSeenAt),
    };
  }
}

export function rollupHourlyToDaily(rows: readonly ActivityCounter[]): readonly ActivityCounter[] {
  const totals = new Map<string, ActivityCounter>();
  for (const row of rows) {
    const bucketStart = startOfUtcDay(row.bucketStart);
    const key = [
      row.botId,
      row.guildId,
      bucketStart.toISOString(),
      row.scope,
      row.subjectId,
      row.channelId,
    ].join(":");
    const existing = totals.get(key);
    if (existing) {
      existing.messages += row.messages;
      existing.voiceSeconds += row.voiceSeconds;
    } else {
      totals.set(key, {
        ...row,
        bucketStart,
        messages: row.messages,
        voiceSeconds: row.voiceSeconds,
      });
    }
  }
  return [...totals.values()].map(cloneCounter).sort(compareCounters);
}

export function buildActivityReport(rows: readonly ActivityCounter[]): {
  messages: number;
  voiceSeconds: number;
  memberRanking: readonly { memberId: string; messages: number; voiceSeconds: number }[];
  channelSeries: readonly { at: Date; messages: number; voiceSeconds: number }[];
} {
  const channelRows = rows.filter((row) => row.scope === "channel");
  const memberRows = rows.filter((row) => row.scope === "member");
  const series = new Map<string, { at: Date; messages: number; voiceSeconds: number }>();
  for (const row of channelRows) {
    const key = row.bucketStart.toISOString();
    const value = series.get(key);
    if (value) {
      value.messages += row.messages;
      value.voiceSeconds += row.voiceSeconds;
    } else {
      series.set(key, {
        at: new Date(row.bucketStart),
        messages: row.messages,
        voiceSeconds: row.voiceSeconds,
      });
    }
  }
  const members = new Map<string, { memberId: string; messages: number; voiceSeconds: number }>();
  for (const row of memberRows) {
    const value = members.get(row.subjectId);
    if (value) {
      value.messages += row.messages;
      value.voiceSeconds += row.voiceSeconds;
    } else {
      members.set(row.subjectId, {
        memberId: row.subjectId,
        messages: row.messages,
        voiceSeconds: row.voiceSeconds,
      });
    }
  }
  const channelSeries = [...series.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
  const memberRanking = [...members.values()].sort(
    (a, b) =>
      b.messages - a.messages ||
      b.voiceSeconds - a.voiceSeconds ||
      a.memberId.localeCompare(b.memberId),
  );
  return {
    messages: channelSeries.reduce((total, item) => total + item.messages, 0),
    voiceSeconds: channelSeries.reduce((total, item) => total + item.voiceSeconds, 0),
    memberRanking,
    channelSeries,
  };
}

export class FixedWindowRateLimiter {
  private readonly windows = new Map<string, { startedAt: number; count: number }>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  consume(key: string, nowMs: number): { allowed: boolean; retryAfterMs: number } {
    const current = this.windows.get(key);
    if (!current || nowMs - current.startedAt >= this.windowMs) {
      this.windows.set(key, { startedAt: nowMs, count: 1 });
      return { allowed: true, retryAfterMs: 0 };
    }
    if (current.count >= this.limit) {
      return { allowed: false, retryAfterMs: this.windowMs - (nowMs - current.startedAt) };
    }
    current.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  }
}

function cloneCounter(row: ActivityCounter): ActivityCounter {
  return { ...row, bucketStart: new Date(row.bucketStart) };
}

function cloneSession(session: VoiceSession): VoiceSession {
  return {
    ...session,
    startedAt: new Date(session.startedAt),
    lastSeenAt: new Date(session.lastSeenAt),
  };
}

function compareCounters(left: ActivityCounter, right: ActivityCounter): number {
  return (
    left.bucketStart.getTime() - right.bucketStart.getTime() ||
    left.scope.localeCompare(right.scope) ||
    left.subjectId.localeCompare(right.subjectId) ||
    left.channelId.localeCompare(right.channelId)
  );
}
