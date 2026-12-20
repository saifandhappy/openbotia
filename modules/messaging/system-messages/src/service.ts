import { renderScript } from "@openbotia/scripting";
import type { RenderedMessage, ScriptContext } from "@openbotia/scripting";

export type SystemMessageKind = "welcome" | "goodbye" | "boost" | "boost-removed" | "join-dm";

export interface SystemMessageRoute {
  kind: SystemMessageKind;
  channelId?: string;
  script: string;
  enabled: boolean;
  selfDestructSeconds?: number;
}

export interface PingOnJoinRoute {
  channelId: string;
  threshold: number;
  message?: string;
  deleteAfterSeconds: number;
}

export interface SystemMessageConfiguration {
  botId: string;
  guildId: string;
  routes: readonly SystemMessageRoute[];
  pingOnJoin: readonly PingOnJoinRoute[];
  welcomeBots: boolean;
  waitForVerification: boolean;
  maximumDmScriptLength: number;
}

export interface SystemMessageRepository {
  get(botId: string, guildId: string): Promise<SystemMessageConfiguration | undefined>;
  save(configuration: SystemMessageConfiguration): Promise<void>;
}

export interface MemberSystemEvent {
  kind: "join" | "leave" | "boost" | "boost-removed";
  botId: string;
  guildId: string;
  guildName: string;
  memberId: string;
  memberName: string;
  isBot: boolean;
  verified: boolean;
  memberCount: number;
  boostCount: number;
  boostTier: number;
  occurredAt: Date;
  raidActive: boolean;
}

export interface ScheduledSystemDeletion {
  schedule(
    id: string,
    runAt: Date,
    payload: { channelId: string; messageId: string },
  ): Promise<void>;
}

export interface SystemMessageGateway {
  sendChannel(
    channelId: string,
    message: RenderedMessage,
    allowedMentions: readonly string[],
  ): Promise<{ id: string }>;
  sendDm(memberId: string, message: RenderedMessage): Promise<void>;
}

export function defaultSystemMessageConfiguration(
  botId: string,
  guildId: string,
): SystemMessageConfiguration {
  return {
    botId,
    guildId,
    routes: [],
    pingOnJoin: [],
    welcomeBots: false,
    waitForVerification: true,
    maximumDmScriptLength: 2_000,
  };
}

export function renderSystemMessage(script: string, event: MemberSystemEvent): RenderedMessage {
  const context: ScriptContext = {
    variables: {
      "user.mention": `<@${event.memberId}>`,
      "user.name": event.memberName,
      "user.id": event.memberId,
      "guild.id": event.guildId,
      "guild.name": event.guildName,
      "guild.count": event.memberCount,
      "boost.count": event.boostCount,
      "boost.tier": event.boostTier,
    },
    now: event.occurredAt,
  };
  return renderScript(script, context);
}

export interface JoinBurstMember {
  memberId: string;
  memberName: string;
  occurredAt: Date;
}

export function groupJoinBurst(
  members: readonly JoinBurstMember[],
  windowMs = 5_000,
): readonly (readonly JoinBurstMember[])[] {
  const sorted = [...members].sort(
    (left, right) => left.occurredAt.getTime() - right.occurredAt.getTime(),
  );
  const groups: JoinBurstMember[][] = [];
  let current: JoinBurstMember[] = [];
  let startedAt = 0;
  for (const member of sorted) {
    if (current.length === 0 || member.occurredAt.getTime() - startedAt <= windowMs) {
      if (current.length === 0) startedAt = member.occurredAt.getTime();
      current.push(member);
    } else {
      groups.push(current);
      current = [member];
      startedAt = member.occurredAt.getTime();
    }
  }
  if (current.length) groups.push(current);
  return groups;
}

export class SlidingRateLimit {
  private readonly entries = new Map<string, number[]>();
  private readonly maximum: number;
  private readonly windowMs: number;

  constructor(maximum: number, windowMs: number) {
    this.maximum = maximum;
    this.windowMs = windowMs;
  }

  allow(key: string, now: Date): boolean {
    const recent = (this.entries.get(key) ?? []).filter(
      (value) => now.getTime() - value < this.windowMs,
    );
    if (recent.length >= this.maximum) {
      this.entries.set(key, recent);
      return false;
    }
    recent.push(now.getTime());
    this.entries.set(key, recent);
    return true;
  }
}

export class SystemMessageService {
  private readonly dmLimit = new SlidingRateLimit(20, 60_000);
  private readonly welcomeLimit = new SlidingRateLimit(5, 5_000);
  private readonly repository: SystemMessageRepository;
  private readonly gateway: SystemMessageGateway;
  private readonly deletionScheduler: ScheduledSystemDeletion | undefined;
  private readonly pendingPings = new Map<string, Array<{ id: string; at: number }>>();

  constructor(
    repository: SystemMessageRepository,
    gateway: SystemMessageGateway,
    deletionScheduler?: ScheduledSystemDeletion,
  ) {
    this.repository = repository;
    this.gateway = gateway;
    this.deletionScheduler = deletionScheduler;
  }

  async configuration(botId: string, guildId: string): Promise<SystemMessageConfiguration> {
    return (
      (await this.repository.get(botId, guildId)) ??
      defaultSystemMessageConfiguration(botId, guildId)
    );
  }

  async save(configuration: SystemMessageConfiguration): Promise<void> {
    if (configuration.routes.length > 250) {
      throw new Error("A server may configure at most 250 system-message routes.");
    }
    for (const route of configuration.routes) {
      renderScript(route.script);
      if (route.kind !== "join-dm" && !route.channelId) {
        throw new Error(`${route.kind} messages require a channel.`);
      }
      if (
        route.selfDestructSeconds !== undefined &&
        (route.selfDestructSeconds < 0 || route.selfDestructSeconds > 600)
      ) {
        throw new Error("Self-destruct delay must be between 0 and 600 seconds.");
      }
    }
    if (configuration.pingOnJoin.length > 100) {
      throw new Error("A server may configure at most 100 ping-on-join routes.");
    }
    for (const route of configuration.pingOnJoin) {
      if (!Number.isSafeInteger(route.threshold) || route.threshold < 1 || route.threshold > 100) {
        throw new Error("Ping-on-join thresholds must be between 1 and 100 members.");
      }
      if (
        !Number.isSafeInteger(route.deleteAfterSeconds) ||
        route.deleteAfterSeconds < 1 ||
        route.deleteAfterSeconds > 60
      ) {
        throw new Error("Ping-on-join deletion delay must be between 1 and 60 seconds.");
      }
      if (route.message) renderScript(route.message);
    }
    await this.repository.save(configuration);
  }

  async preview(
    kind: SystemMessageKind,
    event: MemberSystemEvent,
  ): Promise<RenderedMessage | undefined> {
    const route = (await this.configuration(event.botId, event.guildId)).routes.find(
      (candidate) => candidate.kind === kind && candidate.enabled,
    );
    return route ? renderSystemMessage(route.script, event) : undefined;
  }

  async process(event: MemberSystemEvent): Promise<{
    sent: number;
    suppressed: "raid" | "verification" | "bot" | "burst" | undefined;
  }> {
    const config = await this.configuration(event.botId, event.guildId);
    if (event.raidActive) return { sent: 0, suppressed: "raid" };
    if (event.kind === "join" && event.isBot && !config.welcomeBots) {
      return { sent: 0, suppressed: "bot" };
    }
    if (event.kind === "join" && config.waitForVerification && !event.verified) {
      return { sent: 0, suppressed: "verification" };
    }
    const welcomeBurst =
      event.kind === "join" && !this.welcomeLimit.allow(event.guildId, event.occurredAt);
    let sent = 0;
    const kind: SystemMessageKind =
      event.kind === "join" ? "welcome" : event.kind === "leave" ? "goodbye" : event.kind;
    for (const route of config.routes.filter(
      (candidate) => candidate.enabled && candidate.kind === kind,
    )) {
      if (kind === "welcome" && welcomeBurst) continue;
      if (!route.channelId) throw new Error(`Enabled ${route.kind} route has no channel.`);
      const rendered = renderSystemMessage(route.script, event);
      if (route.selfDestructSeconds && !this.deletionScheduler) {
        throw new Error(
          "Self-destruct is configured but no persistent deletion scheduler is available.",
        );
      }
      const result = await this.gateway.sendChannel(route.channelId, rendered, [
        `user:${event.memberId}`,
      ]);
      sent += 1;
      if (route.selfDestructSeconds) {
        await this.deletionScheduler?.schedule(
          `system-message-delete:${result.id}`,
          new Date(event.occurredAt.getTime() + route.selfDestructSeconds * 1_000),
          { channelId: route.channelId, messageId: result.id },
        );
      }
    }

    if (event.kind === "join") {
      const dm = config.routes.find((route) => route.enabled && route.kind === "join-dm");
      if (dm) {
        if (dm.script.length > config.maximumDmScriptLength) {
          throw new Error("The join DM script is too long.");
        }
        if (!this.dmLimit.allow(event.guildId, event.occurredAt)) {
          return { sent, suppressed: "burst" };
        }
        const rendered = renderSystemMessage(dm.script, event);
        const sourceNotice = `Message from ${event.guildName}.`;
        if (rendered.content) rendered.content = `${sourceNotice}\n${rendered.content}`;
        else rendered.content = sourceNotice;
        await this.gateway.sendDm(event.memberId, rendered);
        sent += 1;
      }
      for (const ping of config.pingOnJoin) {
        const key = `${event.guildId}:${ping.channelId}`;
        const pending = (this.pendingPings.get(key) ?? []).filter(
          (member) => event.occurredAt.getTime() - member.at <= 60_000,
        );
        pending.push({ id: event.memberId, at: event.occurredAt.getTime() });
        this.pendingPings.set(key, pending);
        if (pending.length < Math.max(1, ping.threshold)) {
          continue;
        }
        this.pendingPings.delete(key);
        const rendered: RenderedMessage = {
          mode: "classic",
          content: `${
            ping.message ? `${renderSystemMessage(ping.message, event).content ?? ""}\n` : ""
          }${pending.map((member) => `<@${member.id}>`).join(" ")}`,
        };
        if (!this.deletionScheduler) {
          throw new Error("Ping-on-join requires a persistent deletion scheduler.");
        }
        const result = await this.gateway.sendChannel(ping.channelId, rendered, [
          `user:${event.memberId}`,
        ]);
        await this.deletionScheduler.schedule(
          `ping-on-join:${result.id}`,
          new Date(event.occurredAt.getTime() + ping.deleteAfterSeconds * 1_000),
          { channelId: ping.channelId, messageId: result.id },
        );
        sent += 1;
      }
    }
    return { sent, suppressed: welcomeBurst ? "burst" : undefined };
  }
}

export class MemorySystemMessageRepository implements SystemMessageRepository {
  private readonly configurations = new Map<string, SystemMessageConfiguration>();

  async get(botId: string, guildId: string): Promise<SystemMessageConfiguration | undefined> {
    const value = this.configurations.get(`${botId}:${guildId}`);
    return value ? structuredClone(value) : undefined;
  }

  async save(configuration: SystemMessageConfiguration): Promise<void> {
    this.configurations.set(
      `${configuration.botId}:${configuration.guildId}`,
      structuredClone(configuration),
    );
  }
}
