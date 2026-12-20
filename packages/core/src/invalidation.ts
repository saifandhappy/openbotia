import type { EntitlementService, EntitlementSubject } from "./entitlements.js";
import type { SettingsRegistry } from "./settings-registry.js";
import type { SettingsTarget } from "./settings-store.js";

export const INVALIDATION_CHANNEL = "openbotia:cache-invalidation";

export type CacheInvalidation =
  | {
      kind: "settings";
      botId: string;
      guildId: string;
      scopeId?: string;
      key: string;
    }
  | {
      kind: "entitlements";
      botId: string;
      guildId?: string;
      userId?: string;
    }
  | {
      kind: "module";
      botId: string;
      guildId: string;
      moduleId: string;
    }
  | {
      kind: "all";
    };

export interface CacheInvalidationEnvelope {
  version: 1;
  event: CacheInvalidation;
  origin: string;
  createdAt: string;
}

export interface InvalidationTransport {
  publish(channel: string, message: string): Promise<number | void>;
  subscribe(
    channel: string,
    listener: (message: string) => void | Promise<void>,
  ): Promise<() => Promise<void> | void>;
}

export interface RedisPublisher {
  publish(channel: string, message: string): Promise<number>;
}

export interface RedisSubscriber {
  subscribe(channel: string): Promise<number | unknown>;
  unsubscribe(channel: string): Promise<number | unknown>;
  on(event: "message", listener: (channel: string, message: string) => void): unknown;
  off(event: "message", listener: (channel: string, message: string) => void): unknown;
}

export class RedisInvalidationTransport implements InvalidationTransport {
  private readonly publisher: RedisPublisher;
  private readonly subscriber: RedisSubscriber;

  constructor(publisher: RedisPublisher, subscriber: RedisSubscriber) {
    this.publisher = publisher;
    this.subscriber = subscriber;
  }

  async publish(channel: string, message: string): Promise<number> {
    return this.publisher.publish(channel, message);
  }

  async subscribe(
    channel: string,
    listener: (message: string) => void | Promise<void>,
  ): Promise<() => Promise<void>> {
    const wrapped = (receivedChannel: string, message: string) => {
      if (receivedChannel === channel) {
        void Promise.resolve(listener(message)).catch(() => undefined);
      }
    };
    this.subscriber.on("message", wrapped);
    await this.subscriber.subscribe(channel);
    return async () => {
      this.subscriber.off("message", wrapped);
      await this.subscriber.unsubscribe(channel);
    };
  }
}

export type CacheInvalidationHandler = (event: CacheInvalidation) => void | Promise<void>;

export class CacheInvalidationBus {
  private readonly handlers = new Set<CacheInvalidationHandler>();
  private unsubscribe: (() => Promise<void> | void) | undefined;
  private readonly origin: string;
  private readonly transport: InvalidationTransport;

  constructor(transport: InvalidationTransport, origin = randomOrigin()) {
    this.transport = transport;
    this.origin = origin;
  }

  onInvalidation(handler: CacheInvalidationHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  async start(): Promise<void> {
    if (this.unsubscribe) {
      return;
    }
    this.unsubscribe = await this.transport.subscribe(INVALIDATION_CHANNEL, (message) =>
      this.receive(message),
    );
  }

  async stop(): Promise<void> {
    await this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  async publish(event: CacheInvalidation): Promise<void> {
    const envelope: CacheInvalidationEnvelope = {
      version: 1,
      event,
      origin: this.origin,
      createdAt: new Date().toISOString(),
    };
    await Promise.all([
      this.transport.publish(INVALIDATION_CHANNEL, JSON.stringify(envelope)),
      this.deliver(event),
    ]);
  }

  private async receive(message: string): Promise<void> {
    const envelope = decodeInvalidationEnvelope(message);
    if (!envelope || envelope.origin === this.origin) {
      return;
    }
    await this.deliver(envelope.event);
  }

  private async deliver(event: CacheInvalidation): Promise<void> {
    await Promise.all([...this.handlers].map((handler) => Promise.resolve(handler(event))));
  }
}

export class MemoryInvalidationTransport implements InvalidationTransport {
  private readonly listeners = new Map<string, Set<(message: string) => void | Promise<void>>>();

  async publish(channel: string, message: string): Promise<number> {
    const listeners = [...(this.listeners.get(channel) ?? [])];
    await Promise.all(listeners.map((listener) => listener(message)));
    return listeners.length;
  }

  async subscribe(
    channel: string,
    listener: (message: string) => void | Promise<void>,
  ): Promise<() => void> {
    const listeners = this.listeners.get(channel) ?? new Set();
    listeners.add(listener);
    this.listeners.set(channel, listeners);
    return () => {
      listeners.delete(listener);
    };
  }
}

export function bindCacheInvalidation(
  bus: CacheInvalidationBus,
  caches: {
    settings?: SettingsRegistry;
    entitlements?: EntitlementService;
  },
): () => void {
  return bus.onInvalidation((event) => {
    if (event.kind === "all") {
      caches.settings?.invalidateAll();
      caches.entitlements?.invalidate();
      return;
    }
    if (event.kind === "settings") {
      caches.settings?.invalidate(invalidationTarget(event), event.key);
      return;
    }
    if (event.kind === "module") {
      caches.settings?.invalidate(invalidationTarget(event));
      return;
    }
    caches.entitlements?.invalidate(entitlementSubject(event));
  });
}

export function decodeInvalidationEnvelope(message: string): CacheInvalidationEnvelope | undefined {
  try {
    const parsed = JSON.parse(message) as Partial<CacheInvalidationEnvelope>;
    if (
      parsed.version !== 1 ||
      typeof parsed.origin !== "string" ||
      typeof parsed.createdAt !== "string" ||
      !parsed.event ||
      typeof parsed.event !== "object" ||
      !("kind" in parsed.event)
    ) {
      return undefined;
    }
    if (!["settings", "entitlements", "module", "all"].includes(String(parsed.event.kind))) {
      return undefined;
    }
    if (!isValidInvalidationEvent(parsed.event)) {
      return undefined;
    }
    return parsed as CacheInvalidationEnvelope;
  } catch {
    return undefined;
  }
}

function isValidInvalidationEvent(value: object): value is CacheInvalidation {
  const event = value as Record<string, unknown>;
  if (event["kind"] === "all") {
    return true;
  }
  if (event["kind"] === "settings") {
    return (
      typeof event["botId"] === "string" &&
      typeof event["guildId"] === "string" &&
      typeof event["key"] === "string"
    );
  }
  if (event["kind"] === "entitlements") {
    return typeof event["botId"] === "string";
  }
  if (event["kind"] === "module") {
    return (
      typeof event["botId"] === "string" &&
      typeof event["guildId"] === "string" &&
      typeof event["moduleId"] === "string"
    );
  }
  return false;
}

function invalidationTarget(
  event: Extract<CacheInvalidation, { kind: "settings" | "module" }>,
): SettingsTarget {
  return {
    botId: event.botId,
    guildId: event.guildId,
    ...(event.kind === "settings" && event.scopeId !== undefined ? { scopeId: event.scopeId } : {}),
  };
}

function entitlementSubject(
  event: Extract<CacheInvalidation, { kind: "entitlements" }>,
): EntitlementSubject {
  return {
    botId: event.botId,
    ...(event.guildId !== undefined ? { guildId: event.guildId } : {}),
    ...(event.userId !== undefined ? { userId: event.userId } : {}),
  };
}

function randomOrigin(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
