import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  authorizeCommand,
  CacheInvalidationBus,
  CommandInputError,
  CommandRegistry,
  EntitlementService,
  EventBus,
  EntitlementLimitError,
  HealthRegistry,
  JobCoordinator,
  JobDeclarationRegistry,
  MemoryEntitlementGrantStore,
  MemoryFakePermissionStore,
  MemoryInvalidationTransport,
  MemoryJobStore,
  MemorySettingsStore,
  MetricsRegistry,
  PrivacyCoordinator,
  SettingsRegistry,
  checkHierarchy,
  bindCacheInvalidation,
  pauseEntriesBeyondLimit,
  parseDuration,
} from "../src/index.js";
import type {
  JobQueue,
  ModuleManifest,
  ScheduledJob,
  SettingsTarget,
  TextTranslator,
} from "../src/index.js";

const target: SettingsTarget = {
  botId: "00000000-0000-0000-0000-000000000001",
  guildId: "123456789012345678",
};

const translator: TextTranslator = {
  translate(key) {
    const messages: Record<string, string> = {
      "module.name": "Test",
      "module.description": "Test module",
      "command.summary": "Echo a message",
      "command.description": "Writes a supplied message.",
      "message.description": "The message to echo.",
      "loud.description": "Use uppercase output.",
      "setting.label": "Prefix",
      "setting.help": "The server command prefix.",
    };
    return messages[key] ?? key;
  },
};

const manifest: ModuleManifest = {
  id: "test",
  name: { key: "module.name", fallback: "Test" },
  description: { key: "module.description", fallback: "Test module" },
  defaultEnabled: true,
  retention: { category: "test configuration", stores: "none", retention: "None." },
  commands: [
    {
      path: ["test", "echo"],
      aliases: ["echo"],
      summary: { key: "command.summary", fallback: "Echo a message" },
      description: { key: "command.description", fallback: "Writes a supplied message." },
      arguments: [
        {
          name: "message",
          description: { key: "message.description", fallback: "The message." },
          type: "string",
          required: true,
          rest: true,
        },
      ],
      flags: [
        {
          name: "loud",
          description: { key: "loud.description", fallback: "Use uppercase output." },
          type: "boolean",
          defaultValue: false,
        },
      ],
      scope: "guild",
      handler: async (context) => ({
        content:
          context.flags["loud"] === true
            ? String(context.args["message"]).toLocaleUpperCase()
            : String(context.args["message"]),
      }),
    },
  ],
  settings: [
    {
      key: "test.prefix",
      type: "string",
      schema: z.string().min(1).max(8),
      defaultValue: ",",
      label: { key: "setting.label", fallback: "Prefix" },
      help: { key: "setting.help", fallback: "The server command prefix." },
      scope: "guild",
    },
  ],
};

describe("command registry", () => {
  it("creates prefix, slash, and help surfaces from one manifest", async () => {
    const registry = new CommandRegistry().registerModule(manifest);
    const parsed = registry.parsePrefix('echo "hello world" --loud');

    expect(parsed?.args).toEqual({ message: "hello world" });
    expect(parsed?.flags).toEqual({ loud: true });
    await expect(
      parsed?.command.handler({
        botId: target.botId,
        guildId: target.guildId,
        actorId: "1",
        transport: "prefix",
        args: parsed.args,
        flags: parsed.flags,
        services: {},
      }),
    ).resolves.toEqual({ content: "HELLO WORLD" });
    const slash = registry.slashCommands(translator).find((payload) => payload.name === "test");
    expect(slash?.options[0]).toMatchObject({
      name: "echo",
      type: "subcommand",
    });
    expect(registry.help(translator)[0]).toMatchObject({
      path: "test echo",
      aliases: ["echo"],
      usage: "test echo <message> [--loud]",
    });
  });

  it("rejects missing arguments and malformed durations", () => {
    const registry = new CommandRegistry().registerModule(manifest);
    expect(() => registry.parsePrefix("echo")).toThrow(CommandInputError);
    expect(parseDuration("1h30m")).toBe(5_400_000);
    expect(() => parseDuration("tomorrow")).toThrow(CommandInputError);
  });

  it("supports direct slash commands without a synthetic subcommand", () => {
    const direct: ModuleManifest = {
      id: "direct",
      name: { key: "module", fallback: "Direct" },
      description: { key: "module", fallback: "Direct" },
      defaultEnabled: true,
      retention: { category: "none", stores: "none", retention: "None." },
      commands: [
        {
          path: ["status"],
          summary: { key: "summary", fallback: "Show status." },
          description: { key: "description", fallback: "Shows status." },
          arguments: [
            {
              name: "detail",
              description: { key: "detail", fallback: "Include detail." },
              type: "boolean",
              required: false,
            },
          ],
          scope: "guild",
          handler: async () => ({ content: "ok" }),
        },
      ],
    };
    const registry = new CommandRegistry().registerModule(direct);
    const slash = registry.slashCommands(translator)[0];

    expect(slash).toMatchObject({
      name: "status",
      options: [],
      arguments: [{ name: "detail", type: "boolean", required: false }],
    });
  });

  it("generates config commands and contracts from settings", async () => {
    const registry = new CommandRegistry().registerModule(manifest);
    const settings = new SettingsRegistry({
      store: new MemorySettingsStore(),
    }).registerModules([manifest]);
    const parsed = registry.parsePrefix("config test set prefix !");

    expect(parsed?.command.path).toEqual(["config", "test", "set"]);
    await parsed?.command.handler({
      botId: target.botId,
      guildId: target.guildId,
      actorId: "actor",
      transport: "prefix",
      args: parsed.args,
      flags: parsed.flags,
      services: { settings },
    });
    await expect(settings.get(target, "test.prefix")).resolves.toBe("!");
    expect(registry.parsePrefix("config test")?.command.path).toEqual(["config", "test", "list"]);
  });

  it("checks the selected setting when a module mixes access levels", () => {
    const prefix = manifest.settings![0]!;
    const registry = new CommandRegistry().registerModule({
      ...manifest,
      settings: [prefix, { ...prefix, key: "test.protected", permission: "administrator" }],
    });
    const principal = {
      id: "manager",
      isOwner: false,
      permissions: new Set(["manage_guild"]),
      roleIds: [],
    };
    for (const action of ["get", "set", "reset"]) {
      const command = registry.findSlash(["config", action], "test")!;
      expect(authorizeCommand(command, principal, { args: { setting: "prefix" } }).allowed).toBe(
        true,
      );
      expect(
        authorizeCommand(command, principal, { args: { setting: "test.protected" } }).allowed,
      ).toBe(false);
      expect(
        authorizeCommand(
          command,
          { ...principal, permissions: new Set() },
          { args: { setting: "prefix" } },
        ).allowed,
      ).toBe(false);
    }
    expect(authorizeCommand(registry.find("config test")!, principal).allowed).toBe(false);
  });

  it("keeps member config values separate within a server", async () => {
    const personal: ModuleManifest = {
      ...manifest,
      settings: [{ ...manifest.settings![0]!, scope: "member" }],
    };
    const settings = new SettingsRegistry({ store: new MemorySettingsStore() }).registerModules([
      personal,
    ]);
    const command = new CommandRegistry().registerModule(personal).find("config test set")!;
    await command.handler({
      ...target,
      actorId: "alice",
      transport: "prefix",
      args: { setting: "prefix", value: "!" },
      flags: {},
      services: { settings },
    });
    expect(await settings.get({ ...target, scopeId: "alice" }, "test.prefix")).toBe("!");
    expect(await settings.get({ ...target, scopeId: "bob" }, "test.prefix")).toBe(",");
    expect(await settings.get(target, "test.prefix")).toBe(",");
  });
});

describe("settings registry", () => {
  it("validates, audits, and undoes a setting through one path", async () => {
    const store = new MemorySettingsStore();
    const registry = new SettingsRegistry({ store }).registerModules([manifest]);
    const context = {
      actor: { id: "42", kind: "member" as const },
      source: "unit-test",
    };

    await expect(registry.get(target, "test.prefix")).resolves.toBe(",");
    const change = await registry.set(target, "test.prefix", "!", context);
    await expect(registry.get(target, "test.prefix")).resolves.toBe("!");
    const undo = await registry.undo(target, change.id, context);

    await expect(registry.get(target, "test.prefix")).resolves.toBe(",");
    expect(undo.undoOf).toBe(change.id);
    await expect(registry.listAudit(target, "test.prefix")).resolves.toHaveLength(2);
  });

  it("does not persist invalid values", async () => {
    const store = new MemorySettingsStore();
    const registry = new SettingsRegistry({ store }).registerModules([manifest]);

    await expect(
      registry.set(target, "test.prefix", "", {
        actor: { id: "42", kind: "member" },
        source: "unit-test",
      }),
    ).rejects.toThrow('Invalid value for setting "test.prefix"');
    await expect(registry.listAudit(target)).resolves.toHaveLength(0);
  });
});

describe("event bus", () => {
  it("runs handlers in declared order and isolates failures", async () => {
    const calls: string[] = [];
    const failures: string[] = [];
    const modules = [20, 10, 30].map((order): ModuleManifest => ({
      id: `order-${order}`,
      name: { key: "", fallback: "" },
      description: { key: "", fallback: "" },
      defaultEnabled: true,
      retention: { category: "test", stores: "none", retention: "None." },
      events: [
        {
          name: "memberJoin",
          order,
          handler: async () => {
            calls.push(String(order));
            if (order === 20) {
              throw new Error("isolated");
            }
          },
        },
      ],
    }));
    const bus = new EventBus((failure) => failures.push(failure.moduleId)).registerModules(modules);

    await expect(
      bus.dispatch(
        "memberJoin",
        {},
        { botId: target.botId, guildId: target.guildId, services: {} },
      ),
    ).resolves.toMatchObject({ handled: 2 });
    expect(calls).toEqual(["10", "20", "30"]);
    expect(failures).toEqual(["order-20"]);
  });
});

class RecordingQueue implements JobQueue {
  readonly enqueued: ScheduledJob[] = [];

  async enqueue(job: ScheduledJob): Promise<void> {
    this.enqueued.push(job);
  }
}

describe("persistent jobs", () => {
  it("recovers a durable job and only runs it once", async () => {
    const store = new MemoryJobStore();
    const firstQueue = new RecordingQueue();
    const firstCoordinator = new JobCoordinator(store, firstQueue);
    const calls: string[] = [];
    firstCoordinator.register("foundation.test", (job) => {
      calls.push(String(job.payload["value"]));
    });
    await firstCoordinator.schedule({
      id: "stable-job-id",
      queue: "timed",
      type: "foundation.test",
      payload: { value: "once" },
      runAt: new Date(Date.now() - 1_000),
    });

    const restartedQueue = new RecordingQueue();
    const restartedCoordinator = new JobCoordinator(store, restartedQueue);
    restartedCoordinator.register("foundation.test", (job) => {
      calls.push(String(job.payload["value"]));
    });
    await restartedCoordinator.restoreDue();
    await restartedCoordinator.execute("stable-job-id");
    await restartedCoordinator.execute("stable-job-id");

    expect(restartedQueue.enqueued).toHaveLength(1);
    expect(calls).toEqual(["once"]);
    expect((await store.get("stable-job-id"))?.status).toBe("completed");
  });

  it("retains an exhausted failure without re-enqueuing it", async () => {
    const store = new MemoryJobStore();
    const queue = new RecordingQueue();
    const coordinator = new JobCoordinator(store, queue);
    coordinator.register("foundation.failure", () => {
      throw new Error("expected failure");
    });
    await coordinator.schedule({
      id: "failing-job",
      queue: "timed",
      type: "foundation.failure",
      payload: {},
      runAt: new Date(),
      maxAttempts: 1,
    });

    await expect(coordinator.execute("failing-job")).resolves.toBe("failed");
    await expect(coordinator.restoreDue()).resolves.toBe(0);
    expect((await store.get("failing-job"))?.lastError).toBe("expected failure");
  });

  it("validates module job declarations and handler uniqueness", () => {
    const jobManifest: ModuleManifest = {
      ...manifest,
      id: "jobs",
      jobs: [
        {
          type: "jobs.test",
          queue: "timed",
          description: { key: "job", fallback: "Test job" },
          handler: () => undefined,
        },
      ],
    };
    const declarations = new JobDeclarationRegistry().registerModules([jobManifest]);

    expect(declarations.definition("jobs.test")?.queue).toBe("timed");
    expect(() => declarations.registerModules([jobManifest])).toThrow("both");
  });
});

describe("permission contracts", () => {
  it("requires native permission for kicking and banning even with delegated administrator", () => {
    const principal = { id: "member", roleIds: [], permissions: new Set<string>(), isOwner: false };
    for (const permission of ["kick_members", "ban_members"]) {
      const command = { ...manifest.commands![0]!, permission };
      expect(
        authorizeCommand(command, principal, { fakePermissions: [permission, "administrator"] })
          .allowed,
      ).toBe(false);
      expect(
        authorizeCommand(command, { ...principal, permissions: new Set([permission]) }).allowed,
      ).toBe(true);
    }
  });

  it("lets fake permissions satisfy commands without satisfying special gates", () => {
    const command = {
      ...manifest.commands![0]!,
      permission: "manage_messages",
      specialGates: ["antinuke-admin" as const],
    };
    const principal = {
      id: "member",
      roleIds: ["moderator"],
      permissions: new Set<string>(),
      isOwner: false,
    };

    expect(
      authorizeCommand(command, principal, { fakePermissions: ["manage_messages"] }),
    ).toMatchObject({ allowed: false, code: "special-gate" });
    expect(
      authorizeCommand({ ...command, specialGates: [] }, principal, {
        fakePermissions: ["administrator"],
      }),
    ).toMatchObject({ allowed: true });
  });

  it("validates role grants and checks both bot and actor hierarchy", async () => {
    const store = new MemoryFakePermissionStore();
    await store.grant({
      botId: "bot",
      guildId: "guild",
      roleId: "role",
      key: "`Ban_Members`",
      grantedBy: "owner",
      grantedAt: new Date().toISOString(),
    });
    await expect(store.list("bot", "guild", ["role"])).resolves.toMatchObject([
      { key: "ban_members" },
    ]);

    const decision = checkHierarchy({
      actor: {
        id: "actor",
        ownerId: "owner",
        botId: "bot",
        highestRolePosition: 5,
      },
      bot: {
        id: "bot",
        ownerId: "owner",
        botId: "bot",
        highestRolePosition: 10,
      },
      target: {
        id: "target",
        ownerId: "owner",
        botId: "bot",
        highestRolePosition: 6,
      },
    });
    expect(decision).toMatchObject({ allowed: false, code: "hierarchy" });
  });
});

describe("entitlements", () => {
  it("resolves and invalidates grants while keeping recovery actions allowed", async () => {
    const grants = new MemoryEntitlementGrantStore();
    let now = new Date("2026-01-01T00:00:00.000Z");
    const service = new EntitlementService({
      defaultTier: "low",
      grants,
      now: () => now,
    })
      .register({ id: "low", values: { "feature.max": 1, "feature.enabled": false } })
      .register({ id: "high", values: { "feature.max": "unlimited", "feature.enabled": true } });
    const subject = { botId: "bot", guildId: "guild" };

    await expect(service.check(subject, "feature.max", 1)).resolves.toMatchObject({
      allowed: false,
      limit: 1,
    });
    await expect(
      service.check(subject, "feature.enabled", 0, { alwaysAllowed: true }),
    ).resolves.toMatchObject({ allowed: true });
    await service.grant({
      subject,
      tierId: "high",
      source: "test",
      createdAt: now.toISOString(),
      expiresAt: "2026-01-02T00:00:00.000Z",
    });
    await expect(service.check(subject, "feature.max", 50)).resolves.toMatchObject({
      allowed: true,
      tierId: "high",
      unlimited: true,
    });
    now = new Date("2026-01-03T00:00:00.000Z");
    await expect(service.check(subject, "feature.enabled")).resolves.toMatchObject({
      allowed: false,
      tierId: "low",
    });
  });

  it("pauses over-limit collection entries without deleting them", () => {
    const result = pauseEntriesBeyondLimit(["one", "two", "three"], {
      allowed: false,
      tierId: "low",
      value: 2,
      current: 3,
      limit: 2,
      remaining: 0,
    });
    expect(result).toEqual({ active: ["one", "two"], paused: ["three"] });
  });

  it("applies entitlement checks in the shared settings write path", async () => {
    const entitlement = new EntitlementService("limited").register({
      id: "limited",
      values: { "test.setting_limit": 1 },
    });
    const entitledManifest: ModuleManifest = {
      ...manifest,
      settings: [
        {
          ...manifest.settings![0]!,
          entitlement: "test.setting_limit",
        },
      ],
    };
    const registry = new SettingsRegistry({
      store: new MemorySettingsStore(),
      entitlements: entitlement,
      entitlementUsage: () => 1,
    }).registerModules([entitledManifest]);

    await expect(
      registry.set(target, "test.prefix", "!", {
        actor: { id: "actor", kind: "member" },
        source: "test",
      }),
    ).rejects.toBeInstanceOf(EntitlementLimitError);
  });
});

describe("cross-process contracts", () => {
  it("delivers settings invalidation to another worker", async () => {
    const transport = new MemoryInvalidationTransport();
    const first = new CacheInvalidationBus(transport, "first");
    const second = new CacheInvalidationBus(transport, "second");
    const received: string[] = [];
    second.onInvalidation((event) => {
      received.push(event.kind);
    });
    await first.start();
    await second.start();

    await first.publish({
      kind: "settings",
      botId: "bot",
      guildId: "guild",
      key: "info.prefix",
    });
    expect(received).toEqual(["settings"]);
  });

  it("applies published invalidation to a process-local settings cache", async () => {
    const transport = new MemoryInvalidationTransport();
    const publisher = new CacheInvalidationBus(transport, "publisher");
    const subscriber = new CacheInvalidationBus(transport, "subscriber");
    const store = new MemorySettingsStore();
    const settings = new SettingsRegistry({ store }).registerModules([manifest]);
    bindCacheInvalidation(subscriber, { settings });
    await publisher.start();
    await subscriber.start();
    await settings.get(target, "test.prefix");
    await store.write({
      target,
      settingKey: "test.prefix",
      oldValue: ",",
      newValue: "?",
      actor: { id: "actor", kind: "member" },
      source: "external",
    });

    await publisher.publish({
      kind: "settings",
      botId: target.botId,
      guildId: target.guildId,
      key: "test.prefix",
    });
    await expect(settings.get(target, "test.prefix")).resolves.toBe("?");
  });

  it("provides health, metrics, export, and erasure skeletons", async () => {
    const metrics = new MetricsRegistry();
    metrics.increment("openbotia_test_total", 2);
    expect(metrics.renderPrometheus()).toContain("openbotia_test_total 2");
    metrics.observe("duration_seconds", 1, { command: "ping" });
    metrics.observe("duration_seconds", 2, { command: "ping" });
    metrics.observe("duration_seconds", 4, { command: "version" });
    const output = metrics.renderPrometheus();
    expect(output.match(/# TYPE duration_seconds histogram/gu)).toHaveLength(1);
    expect(output).toContain('duration_seconds_count{command="ping"} 2');
    expect(output).toContain('duration_seconds_sum{command="ping"} 3');

    const health = new HealthRegistry().register("database", () => true);
    await expect(health.check()).resolves.toMatchObject({ status: "healthy" });

    const privacyManifest: ModuleManifest = {
      ...manifest,
      id: "privacy",
      data: [
        {
          name: "privacy_rows",
          purpose: "Test data",
          retention: "one day",
          scope: "guild",
          onGuildDelete: "delete",
          onUserDelete: "retain",
        },
      ],
    };
    const privacy = new PrivacyCoordinator().registerModule(privacyManifest, {
      export: async () => ({ rows: 2 }),
      erase: async () => ({ deleted: 2, anonymized: 0, retained: 0 }),
    });
    const subject = { botId: "bot", guildId: "guild" };
    await expect(privacy.export(subject)).resolves.toMatchObject({
      version: 1,
      modules: [expect.objectContaining({ moduleId: "privacy" })],
    });
    await expect(privacy.erase(subject)).resolves.toMatchObject({
      privacy: { deleted: 2 },
    });
  });
});
