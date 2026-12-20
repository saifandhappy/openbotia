import type { JsonValue } from "@openbotia/core";

export interface SetupTarget {
  botId: string;
  guildId: string;
}

export type SetupPreset = "community" | "gaming" | "support" | "minimal" | "moderation";
export type SetupStatus = "pending" | "applied" | "failed" | "undone";
export type SetupResourceKind = "role" | "channel" | "category";

export interface PlannedSetting {
  key: string;
  value: JsonValue;
}

export interface PlannedResource {
  logicalKey: string;
  kind: SetupResourceKind;
  name: string;
  parentLogicalKey: string | null;
}

export interface SetupResource {
  id: string;
  setupRunId: string;
  logicalKey: string;
  kind: SetupResourceKind;
  discordId: string;
  createdBySetup: boolean;
  initialFingerprint: string;
  createdAt: Date;
}

export interface SetupRun {
  id: string;
  botId: string;
  guildId: string;
  actorId: string;
  preset: SetupPreset;
  status: SetupStatus;
  plannedSettings: readonly PlannedSetting[];
  plannedResources: readonly PlannedResource[];
  resources: readonly SetupResource[];
  createdAt: Date;
  appliedAt: Date | null;
  undoneAt: Date | null;
  error: string | null;
}

export interface SetupStore {
  save(run: SetupRun): Promise<void>;
  run(target: SetupTarget, id: string): Promise<SetupRun | undefined>;
  latest(target: SetupTarget): Promise<SetupRun | undefined>;
}

export interface ExistingSetupResource {
  discordId: string;
  fingerprint: string;
}

export interface SetupResourceAdapter {
  find(target: SetupTarget, resource: PlannedResource): Promise<ExistingSetupResource | undefined>;
  create(
    target: SetupTarget,
    resource: PlannedResource,
    parentDiscordId: string | null,
  ): Promise<ExistingSetupResource>;
  fingerprint(
    target: SetupTarget,
    kind: SetupResourceKind,
    discordId: string,
  ): Promise<string | undefined>;
  remove(target: SetupTarget, kind: SetupResourceKind, discordId: string): Promise<void>;
}

export interface SetupSettingsAdapter {
  writeBatch(
    target: SetupTarget,
    actorId: string,
    values: readonly PlannedSetting[],
    batchId: string,
  ): Promise<void>;
  moduleState(
    target: SetupTarget,
    actorId: string,
    moduleId: string,
    enabled: boolean,
    batchId: string,
  ): Promise<void>;
}

export interface SetupGreetingAdapter {
  sendJoinGreeting(
    target: SetupTarget,
    options: { prefix: string; dashboardUrl: string | null },
  ): Promise<void>;
  sendOwnerDm(target: SetupTarget, options: { dashboardUrl: string | null }): Promise<void>;
}

export interface SetupPermissionsAdapter {
  missing(target: SetupTarget, moduleIds: readonly string[]): Promise<readonly string[]>;
}

export class MemorySetupStore implements SetupStore {
  private readonly records = new Map<string, SetupRun>();

  async save(run: SetupRun): Promise<void> {
    this.records.set(run.id, cloneRun(run));
  }

  async run(target: SetupTarget, id: string): Promise<SetupRun | undefined> {
    const run = this.records.get(id);
    return run && run.botId === target.botId && run.guildId === target.guildId
      ? cloneRun(run)
      : undefined;
  }

  async latest(target: SetupTarget): Promise<SetupRun | undefined> {
    const latest = [...this.records.values()]
      .filter((run) => run.botId === target.botId && run.guildId === target.guildId)
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())[0];
    return latest ? cloneRun(latest) : undefined;
  }
}

export class SetupService {
  private readonly store: SetupStore;
  private readonly resources: SetupResourceAdapter;
  private readonly settings: SetupSettingsAdapter;
  private readonly permissionAdapter: SetupPermissionsAdapter;
  private readonly greeting: SetupGreetingAdapter;

  constructor(
    store: SetupStore,
    resources: SetupResourceAdapter,
    settings: SetupSettingsAdapter,
    permissions: SetupPermissionsAdapter,
    greeting: SetupGreetingAdapter,
  ) {
    this.store = store;
    this.resources = resources;
    this.settings = settings;
    this.permissionAdapter = permissions;
    this.greeting = greeting;
  }

  async begin(target: SetupTarget, actorId: string, presetInput: SetupPreset): Promise<SetupRun> {
    if (!isPreset(presetInput)) {
      throw new Error(`Unknown setup preset "${presetInput}".`);
    }
    const run: SetupRun = {
      id: crypto.randomUUID(),
      ...target,
      actorId,
      preset: presetInput,
      status: "pending",
      plannedSettings: presetSettings(presetInput),
      plannedResources: presetResources(presetInput),
      resources: [],
      createdAt: new Date(),
      appliedAt: null,
      undoneAt: null,
      error: null,
    };
    await this.store.save(run);
    return cloneRun(run);
  }

  async confirm(target: SetupTarget, runId: string, actorId: string): Promise<SetupRun> {
    const run = await this.requireRun(target, runId);
    if (run.actorId !== actorId) {
      throw new Error("Only the administrator who opened setup may confirm it.");
    }
    if (run.status === "applied") {
      return cloneRun(run);
    }
    if (run.status !== "pending" && run.status !== "failed") {
      throw new Error(`A ${run.status} setup cannot be confirmed.`);
    }
    const logicalIds = new Map<string, string>();
    try {
      const resources: SetupResource[] = [...run.resources];
      for (const planned of run.plannedResources) {
        const existingRecord = resources.find(
          (resource) => resource.logicalKey === planned.logicalKey,
        );
        if (existingRecord) {
          logicalIds.set(planned.logicalKey, existingRecord.discordId);
          continue;
        }
        const existing = await this.resources.find(target, planned);
        const actual =
          existing ??
          (await this.resources.create(
            target,
            planned,
            planned.parentLogicalKey ? (logicalIds.get(planned.parentLogicalKey) ?? null) : null,
          ));
        logicalIds.set(planned.logicalKey, actual.discordId);
        resources.push({
          id: crypto.randomUUID(),
          setupRunId: run.id,
          logicalKey: planned.logicalKey,
          kind: planned.kind,
          discordId: actual.discordId,
          createdBySetup: existing === undefined,
          initialFingerprint: actual.fingerprint,
          createdAt: new Date(),
        });
        run.resources = resources;
        run.error = null;
        await this.store.save(run);
      }
      const batchId = `setup:${run.id}`;
      await this.settings.writeBatch(target, actorId, run.plannedSettings, batchId);
      for (const moduleId of presetModules(run.preset)) {
        await this.settings.moduleState(target, actorId, moduleId, true, batchId);
      }
      run.status = "applied";
      run.appliedAt = new Date();
      run.error = null;
      await this.store.save(run);
      return cloneRun(run);
    } catch (error) {
      run.status = "failed";
      run.error = error instanceof Error ? error.message : String(error);
      await this.store.save(run);
      throw error;
    }
  }

  async status(target: SetupTarget): Promise<SetupRun | undefined> {
    return this.store.latest(target);
  }

  async undo(
    target: SetupTarget,
    runId: string,
    actorId: string,
  ): Promise<{ removed: number; skipped: number; run: SetupRun }> {
    const run = await this.requireRun(target, runId);
    if (run.actorId !== actorId) {
      throw new Error("Only the administrator who applied setup may undo it.");
    }
    if (run.status !== "applied") {
      throw new Error("Only a successfully applied setup can be undone.");
    }
    let removed = 0;
    let skipped = 0;
    for (const resource of [...run.resources].reverse()) {
      if (!resource.createdBySetup) {
        skipped += 1;
        continue;
      }
      const fingerprint = await this.resources.fingerprint(
        target,
        resource.kind,
        resource.discordId,
      );
      if (fingerprint === undefined || fingerprint !== resource.initialFingerprint) {
        skipped += 1;
        continue;
      }
      await this.resources.remove(target, resource.kind, resource.discordId);
      removed += 1;
    }
    run.status = "undone";
    run.undoneAt = new Date();
    await this.store.save(run);
    return { removed, skipped, run: cloneRun(run) };
  }

  async permissions(target: SetupTarget, moduleIds: readonly string[]): Promise<readonly string[]> {
    return this.permissionAdapter.missing(target, moduleIds);
  }

  async welcome(target: SetupTarget): Promise<void> {
    await this.greeting.sendJoinGreeting(target, {
      prefix: ",",
      dashboardUrl: null,
    });
    await this.greeting.sendOwnerDm(target, { dashboardUrl: null });
  }

  private async requireRun(target: SetupTarget, runId: string): Promise<SetupRun> {
    const run = await this.store.run(target, runId);
    if (!run) {
      throw new Error("That setup run does not exist.");
    }
    return run;
  }
}

export function presetSettings(preset: SetupPreset): readonly PlannedSetting[] {
  const base: PlannedSetting[] = [
    { key: "info.prefix", value: "," },
    { key: "info.language", value: "en" },
  ];
  if (preset === "minimal") {
    return base;
  }
  if (preset === "support") {
    return [
      ...base,
      { key: "tickets.transcripts", value: true },
      { key: "tickets.transcript_retention_days", value: 90 },
    ];
  }
  if (preset === "gaming") {
    return [
      ...base,
      { key: "levels.message_minimum", value: 15 },
      { key: "levels.message_maximum", value: 25 },
    ];
  }
  if (preset === "community") {
    return [
      ...base,
      { key: "starboard.maximum_age_days", value: 30 },
      { key: "levels.stack_rewards", value: true },
    ];
  }
  return base;
}

export function presetResources(preset: SetupPreset): readonly PlannedResource[] {
  if (preset === "minimal") {
    return [];
  }
  return [
    {
      logicalKey: "staff-category",
      kind: "category",
      name: "Staff",
      parentLogicalKey: null,
    },
    {
      logicalKey: "log-channel",
      kind: "channel",
      name: "moderation-log",
      parentLogicalKey: "staff-category",
    },
    {
      logicalKey: "jail-channel",
      kind: "channel",
      name: "jail",
      parentLogicalKey: "staff-category",
    },
    {
      logicalKey: "jailed-role",
      kind: "role",
      name: "jailed",
      parentLogicalKey: null,
    },
    {
      logicalKey: "imute-role",
      kind: "role",
      name: "imute",
      parentLogicalKey: null,
    },
    {
      logicalKey: "rmute-role",
      kind: "role",
      name: "rmute",
      parentLogicalKey: null,
    },
  ];
}

function presetModules(preset: SetupPreset): readonly string[] {
  if (preset === "community") {
    return ["levels", "starboard"];
  }
  if (preset === "gaming") {
    return ["levels", "voicemaster"];
  }
  if (preset === "support") {
    return ["tickets"];
  }
  return [];
}

function isPreset(value: string): value is SetupPreset {
  return ["community", "gaming", "support", "minimal", "moderation"].includes(value);
}

function cloneRun(run: SetupRun): SetupRun {
  return {
    ...run,
    plannedSettings: run.plannedSettings.map((setting) => ({
      ...setting,
      value: structuredClone(setting.value),
    })),
    plannedResources: run.plannedResources.map((resource) => ({ ...resource })),
    resources: run.resources.map((resource) => ({
      ...resource,
      createdAt: new Date(resource.createdAt),
    })),
    createdAt: new Date(run.createdAt),
    appliedAt: run.appliedAt ? new Date(run.appliedAt) : null,
    undoneAt: run.undoneAt ? new Date(run.undoneAt) : null,
  };
}
