export type SetupPreset = "minimal" | "community" | "gaming" | "support";
export type SetupResourceKind = "category" | "text-channel" | "role";

export interface SetupResourcePlan {
  key: string;
  kind: SetupResourceKind;
  name: string;
  parentKey?: string;
  private: boolean;
  settingKey?: string;
}

export interface SetupResourceResult {
  planKey: string;
  id: string;
  created: boolean;
  fingerprint: string;
}

export interface SetupRun {
  id: string;
  botId: string;
  guildId: string;
  actorId: string;
  preset: SetupPreset;
  status: "pending" | "applying" | "complete" | "undone";
  createdAt: Date;
  resources: readonly SetupResourcePlan[];
  settings: Readonly<Record<string, string>>;
  results: readonly SetupResourceResult[];
  previousSettings?: Readonly<Record<string, string | null>>;
  appliedSettings?: Readonly<Record<string, string>>;
}

export interface SetupRepository {
  saveRun(run: SetupRun): Promise<void>;
  getRun(botId: string, guildId: string, id: string): Promise<SetupRun | undefined>;
  latestRun(botId: string, guildId: string): Promise<SetupRun | undefined>;
  setPersonalPrefix(botId: string, userId: string, prefix: string | null): Promise<void>;
  getPersonalPrefix(botId: string, userId: string): Promise<string | undefined>;
}

export interface ResourceSnapshot {
  id: string;
  fingerprint: string;
}

export interface SetupGateway {
  findResource(
    guildId: string,
    kind: SetupResourceKind,
    name: string,
    parentId?: string,
  ): Promise<ResourceSnapshot | undefined>;
  createResource(
    guildId: string,
    plan: SetupResourcePlan,
    parentId?: string,
  ): Promise<ResourceSnapshot>;
  fingerprint(
    guildId: string,
    resource: { kind: SetupResourceKind; id: string },
  ): Promise<string | undefined>;
  deleteResource(guildId: string, resource: { kind: SetupResourceKind; id: string }): Promise<void>;
  applySetting(guildId: string, key: string, value: string): Promise<void>;
  readSetting(guildId: string, key: string): Promise<string | undefined>;
  clearSetting(guildId: string, key: string): Promise<void>;
}

export interface SetupPermissionInventory {
  required: readonly string[];
  available: readonly string[];
}

export function missingSetupPermissions(inventory: SetupPermissionInventory): readonly string[] {
  const available = new Set(inventory.available);
  return inventory.required.filter((permission) => !available.has(permission));
}

export function presetPlan(preset: SetupPreset): {
  resources: readonly SetupResourcePlan[];
  settings: Readonly<Record<string, string>>;
} {
  const resources: SetupResourcePlan[] = [
    {
      key: "moderation-category",
      kind: "category",
      name: "OpenBotia Moderation",
      private: true,
    },
    {
      key: "mod-log",
      kind: "text-channel",
      name: "mod-log",
      parentKey: "moderation-category",
      private: true,
      settingKey: "logging.moderation_channel",
    },
    {
      key: "jail-channel",
      kind: "text-channel",
      name: "jail",
      parentKey: "moderation-category",
      private: true,
      settingKey: "moderation.jail_channel",
    },
    {
      key: "jailed-role",
      kind: "role",
      name: "jailed",
      private: false,
      settingKey: "moderation.jailed_role",
    },
    {
      key: "image-mute-role",
      kind: "role",
      name: "imute",
      private: false,
      settingKey: "moderation.image_mute_role",
    },
    {
      key: "reaction-mute-role",
      kind: "role",
      name: "rmute",
      private: false,
      settingKey: "moderation.reaction_mute_role",
    },
  ];
  const settings: Record<string, string> = {};
  if (preset === "community" || preset === "gaming") {
    resources.push({
      key: "welcome-channel",
      kind: "text-channel",
      name: "welcome",
      private: false,
      settingKey: "system-messages.welcome_channel",
    });
    settings["system-messages.welcome_script"] = "Welcome {user.mention} to {guild.name}!";
  }
  if (preset === "support") {
    settings["moderation.require_reason"] = "true";
  }
  if (preset === "minimal") {
    settings["moderation.dm_target"] = "false";
  }
  return { resources, settings };
}

export class SetupService {
  private readonly repository: SetupRepository;
  private readonly gateway: SetupGateway;
  private readonly now: () => Date;

  constructor(
    repository: SetupRepository,
    gateway: SetupGateway,
    now: () => Date = () => new Date(),
  ) {
    this.repository = repository;
    this.gateway = gateway;
    this.now = now;
  }

  async plan(
    botId: string,
    guildId: string,
    actorId: string,
    preset: SetupPreset,
  ): Promise<SetupRun> {
    const latest = await this.repository.latestRun(botId, guildId);
    if (latest?.status === "pending") {
      return structuredClone(latest);
    }
    const bundle = presetPlan(preset);
    const run: SetupRun = {
      id: crypto.randomUUID(),
      botId,
      guildId,
      actorId,
      preset,
      status: "pending",
      createdAt: this.now(),
      resources: bundle.resources,
      settings: bundle.settings,
      results: [],
    };
    await this.repository.saveRun(run);
    return structuredClone(run);
  }

  async confirm(botId: string, guildId: string, actorId: string, runId: string): Promise<SetupRun> {
    const persisted = await this.repository.getRun(botId, guildId, runId);
    if (!persisted) throw new Error(`Setup run "${runId}" was not found.`);
    if (persisted.actorId !== actorId) {
      throw new Error("The setup confirmation must be issued by the administrator who started it.");
    }
    if (persisted.status === "complete") return structuredClone(persisted);
    if (persisted.status === "undone") throw new Error("That setup run has already been undone.");
    let run: SetupRun = {
      ...persisted,
      status: "applying",
      results: [...persisted.results],
    };
    const settingKeys = [
      ...new Set([
        ...run.resources.flatMap((resource) => (resource.settingKey ? [resource.settingKey] : [])),
        ...Object.keys(run.settings),
      ]),
    ];
    const previousSettings = run.previousSettings
      ? { ...run.previousSettings }
      : Object.fromEntries(
          await Promise.all(
            settingKeys.map(async (key) => [
              key,
              (await this.gateway.readSetting(guildId, key)) ?? null,
            ]),
          ),
        );
    const appliedSettings = { ...(run.appliedSettings ?? {}) };
    run = { ...run, previousSettings };
    await this.repository.saveRun(run);
    const resultByKey = new Map(run.results.map((result) => [result.planKey, result]));
    for (const resource of run.resources) {
      const saved = resultByKey.get(resource.key);
      if (saved) {
        if (resource.settingKey) {
          await this.gateway.applySetting(guildId, resource.settingKey, saved.id);
          appliedSettings[resource.settingKey] = saved.id;
          await this.repository.saveRun({ ...run, appliedSettings });
        }
        continue;
      }
      const parent = resource.parentKey ? resultByKey.get(resource.parentKey)?.id : undefined;
      if (resource.parentKey && !parent) {
        throw new Error(`The parent resource for "${resource.name}" is unavailable.`);
      }
      const existing = await this.gateway.findResource(
        guildId,
        resource.kind,
        resource.name,
        parent,
      );
      const resolved = existing ?? (await this.gateway.createResource(guildId, resource, parent));
      const result: SetupResourceResult = {
        planKey: resource.key,
        id: resolved.id,
        created: existing === undefined,
        fingerprint: resolved.fingerprint,
      };
      const updatedResults = [...resultByKey.values(), result];
      resultByKey.set(resource.key, result);
      await this.repository.saveRun({ ...run, results: updatedResults });
      if (resource.settingKey) {
        await this.gateway.applySetting(guildId, resource.settingKey, resolved.id);
        appliedSettings[resource.settingKey] = resolved.id;
      }
    }
    for (const [key, value] of Object.entries(run.settings)) {
      await this.gateway.applySetting(guildId, key, value);
      appliedSettings[key] = value;
    }
    const complete: SetupRun = {
      ...run,
      status: "complete",
      results: [...resultByKey.values()],
      previousSettings,
      appliedSettings,
    };
    await this.repository.saveRun(complete);
    return complete;
  }

  async status(
    botId: string,
    guildId: string,
  ): Promise<{
    configured: boolean;
    run: SetupRun | undefined;
    missing: readonly string[];
  }> {
    const run = await this.repository.latestRun(botId, guildId);
    if (!run) return { configured: false, run: undefined, missing: ["setup has not run"] };
    const missing: string[] = [];
    for (const result of run.results) {
      const plan = run.resources.find((resource) => resource.key === result.planKey);
      if (!plan) continue;
      const fingerprint = await this.gateway.fingerprint(guildId, {
        kind: plan.kind,
        id: result.id,
      });
      if (!fingerprint) missing.push(`${plan.name} is missing`);
    }
    return { configured: run.status === "complete" && missing.length === 0, run, missing };
  }

  async undo(
    botId: string,
    guildId: string,
    actorId: string,
    runId: string,
  ): Promise<{ removed: readonly string[]; kept: readonly string[] }> {
    const run = await this.repository.getRun(botId, guildId, runId);
    if (!run) throw new Error(`Setup run "${runId}" was not found.`);
    if (run.actorId !== actorId)
      throw new Error("Only the administrator who ran setup may undo it.");
    if (run.status !== "complete") throw new Error("Only a completed setup run can be undone.");
    const removed: string[] = [];
    const kept: string[] = [];
    for (const result of [...run.results].reverse()) {
      if (!result.created) {
        kept.push(result.planKey);
        continue;
      }
      const plan = run.resources.find((resource) => resource.key === result.planKey);
      if (!plan) {
        kept.push(result.planKey);
        continue;
      }
      const fingerprint = await this.gateway.fingerprint(guildId, {
        kind: plan.kind,
        id: result.id,
      });
      if (fingerprint !== result.fingerprint) {
        kept.push(result.planKey);
        continue;
      }
      await this.gateway.deleteResource(guildId, { kind: plan.kind, id: result.id });
      removed.push(result.planKey);
    }
    for (const [key, applied] of Object.entries(run.appliedSettings ?? {})) {
      const current = await this.gateway.readSetting(guildId, key);
      if (current !== applied) continue;
      const previous = run.previousSettings?.[key] ?? null;
      if (previous === null) {
        await this.gateway.clearSetting(guildId, key);
      } else {
        await this.gateway.applySetting(guildId, key, previous);
      }
    }
    await this.repository.saveRun({ ...run, status: "undone" });
    return { removed, kept };
  }

  async setPrefix(botId: string, userId: string, prefix: string | null): Promise<void> {
    if (prefix !== null && (!/^\S{1,5}$/u.test(prefix) || prefix === "`")) {
      throw new Error("A personal prefix must be 1-5 non-space characters.");
    }
    await this.repository.setPersonalPrefix(botId, userId, prefix);
  }

  async personalPrefix(botId: string, userId: string): Promise<string | undefined> {
    return this.repository.getPersonalPrefix(botId, userId);
  }
}

export class MemorySetupRepository implements SetupRepository {
  private readonly runs = new Map<string, SetupRun>();
  private readonly latest = new Map<string, string>();
  private readonly personalPrefixes = new Map<string, string>();

  async saveRun(run: SetupRun): Promise<void> {
    this.runs.set(`${run.botId}:${run.guildId}:${run.id}`, structuredClone(run));
    this.latest.set(`${run.botId}:${run.guildId}`, run.id);
  }

  async getRun(botId: string, guildId: string, id: string): Promise<SetupRun | undefined> {
    const run = this.runs.get(`${botId}:${guildId}:${id}`);
    return run ? structuredClone(run) : undefined;
  }

  async latestRun(botId: string, guildId: string): Promise<SetupRun | undefined> {
    const id = this.latest.get(`${botId}:${guildId}`);
    return id ? this.getRun(botId, guildId, id) : undefined;
  }

  async setPersonalPrefix(botId: string, userId: string, prefix: string | null): Promise<void> {
    const key = `${botId}:${userId}`;
    if (prefix === null) this.personalPrefixes.delete(key);
    else this.personalPrefixes.set(key, prefix);
  }

  async getPersonalPrefix(botId: string, userId: string): Promise<string | undefined> {
    return this.personalPrefixes.get(`${botId}:${userId}`);
  }
}
