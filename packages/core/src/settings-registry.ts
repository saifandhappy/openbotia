import type { JsonValue } from "./json.js";
import type { EntitlementService } from "./entitlements.js";
import { EntitlementLimitError } from "./entitlements.js";
import type { ModuleManifest, SettingDefinition } from "./manifest.js";
import { RegistryConflictError, SettingPermissionError, SettingValidationError } from "./errors.js";
import type { AuditEntry, SettingsActor, SettingsStore, SettingsTarget } from "./settings-store.js";

export interface SettingChangeContext {
  actor: SettingsActor;
  source: string;
  batchId?: string;
}

export interface SettingAuthorizer {
  canWrite(
    definition: SettingDefinition,
    target: SettingsTarget,
    actor: SettingsActor,
  ): Promise<boolean>;
}

export interface SettingsRegistryOptions {
  store: SettingsStore;
  authorizer?: SettingAuthorizer;
  onChanged?: (key: string, target: SettingsTarget) => Promise<void> | void;
  entitlements?: EntitlementService;
  entitlementUsage?: (
    definition: SettingDefinition,
    target: SettingsTarget,
  ) => Promise<number> | number;
}

export class SettingsRegistry {
  private readonly definitions = new Map<string, SettingDefinition>();
  private readonly moduleSettings = new Map<string, readonly SettingDefinition[]>();
  private readonly cache = new Map<string, JsonValue>();
  private readonly options: SettingsRegistryOptions;

  constructor(options: SettingsRegistryOptions) {
    this.options = options;
  }

  registerModules(manifests: Iterable<ModuleManifest>): this {
    for (const manifest of manifests) {
      for (const setting of manifest.settings ?? []) {
        if (this.definitions.has(setting.key)) {
          throw new RegistryConflictError(`Setting "${setting.key}" is already registered.`);
        }
        const parsed = setting.schema.safeParse(setting.defaultValue);
        if (!parsed.success) {
          throw new SettingValidationError(
            setting.key,
            parsed.error.issues.map((issue) => issue.message),
          );
        }
        this.definitions.set(setting.key, setting);
      }
      this.moduleSettings.set(manifest.id, manifest.settings ?? []);
    }
    return this;
  }

  definition(key: string): SettingDefinition | undefined {
    return this.definitions.get(key);
  }

  definitionsFor(moduleId: string): readonly SettingDefinition[] {
    return this.moduleSettings.get(moduleId) ?? [];
  }

  async get<T = JsonValue>(target: SettingsTarget, key: string): Promise<T> {
    const definition = this.requireDefinition(key);
    const cacheKey = this.cacheKey(target, key);
    const cached = this.cache.get(cacheKey);
    if (cached !== undefined) {
      return structuredClone(cached) as T;
    }

    const stored = await this.options.store.get(target, key);
    const value = stored ?? definition.defaultValue;
    this.cache.set(cacheKey, structuredClone(value));
    return structuredClone(value) as T;
  }

  async set(
    target: SettingsTarget,
    key: string,
    input: unknown,
    context: SettingChangeContext,
  ): Promise<AuditEntry> {
    const definition = this.requireDefinition(key);
    const allowed = this.options.authorizer
      ? await this.options.authorizer.canWrite(definition, target, context.actor)
      : true;
    if (!allowed) {
      throw new SettingPermissionError(key);
    }

    const parsed = definition.schema.safeParse(input);
    if (!parsed.success) {
      throw new SettingValidationError(
        key,
        parsed.error.issues.map((issue) => issue.message),
      );
    }

    if (definition.entitlement && this.options.entitlements) {
      const current = (await this.options.entitlementUsage?.(definition, target)) ?? 0;
      const entitlement = await this.options.entitlements.check(
        { botId: target.botId, guildId: target.guildId, userId: context.actor.id },
        definition.entitlement,
        current,
      );
      if (!entitlement.allowed) {
        throw new EntitlementLimitError(definition.entitlement, entitlement);
      }
    }

    const oldValue = await this.get<JsonValue>(target, key);
    const newValue = parsed.data as JsonValue;
    const entry = await this.options.store.write({
      target,
      settingKey: key,
      oldValue,
      newValue: structuredClone(newValue),
      actor: context.actor,
      source: context.source,
      ...(context.batchId !== undefined ? { batchId: context.batchId } : {}),
    });
    await this.publishInvalidation(target, key);
    await definition.onChanged?.(structuredClone(newValue), {
      source: context.source,
    });
    return entry;
  }

  async reset(
    target: SettingsTarget,
    key: string,
    context: SettingChangeContext,
  ): Promise<AuditEntry> {
    const definition = this.requireDefinition(key);
    return this.set(target, key, structuredClone(definition.defaultValue), context);
  }

  async undo(
    target: SettingsTarget,
    id: string,
    context: SettingChangeContext,
  ): Promise<AuditEntry> {
    const original = await this.options.store.findAudit(target, id);
    if (!original) {
      throw new Error(`Audit entry "${id}" was not found.`);
    }
    const definition = this.requireDefinition(original.settingKey);
    const allowed = this.options.authorizer
      ? await this.options.authorizer.canWrite(definition, target, context.actor)
      : true;
    if (!allowed) {
      throw new SettingPermissionError(original.settingKey);
    }

    const parsed = definition.schema.safeParse(original.oldValue);
    if (!parsed.success) {
      throw new SettingValidationError(
        original.settingKey,
        parsed.error.issues.map((issue) => issue.message),
      );
    }

    const entry = await this.options.store.undo(
      {
        target,
        settingKey: original.settingKey,
        oldValue: original.newValue,
        newValue: parsed.data as JsonValue,
        actor: context.actor,
        source: context.source,
        undoOf: original.id,
        ...(context.batchId !== undefined ? { batchId: context.batchId } : {}),
      },
      original.id,
    );
    await this.publishInvalidation(target, original.settingKey);
    await definition.onChanged?.(structuredClone(parsed.data) as JsonValue, {
      source: context.source,
    });
    return entry;
  }

  async listAudit(target: SettingsTarget, settingKey?: string): Promise<readonly AuditEntry[]> {
    const entries = await this.options.store.listAudit(target, settingKey);
    return entries.map((entry) => {
      const definition = this.definitions.get(entry.settingKey);
      if (definition && !definition.sensitive) {
        return entry;
      }
      return {
        ...entry,
        oldValue: null,
        newValue: null,
      };
    });
  }

  invalidate(target: SettingsTarget, key?: string): void {
    if (key !== undefined) {
      this.cache.delete(this.cacheKey(target, key));
      return;
    }
    const prefix = `${target.botId}:${target.guildId}:${target.scopeId ?? ""}:`;
    for (const cacheKey of this.cache.keys()) {
      if (cacheKey.startsWith(prefix)) {
        this.cache.delete(cacheKey);
      }
    }
  }

  invalidateAll(): void {
    this.cache.clear();
  }

  private requireDefinition(key: string): SettingDefinition {
    const definition = this.definitions.get(key);
    if (!definition) {
      throw new RegistryConflictError(`Setting "${key}" is not registered.`);
    }
    return definition;
  }

  private cacheKey(target: SettingsTarget, key: string): string {
    return `${target.botId}:${target.guildId}:${target.scopeId ?? ""}:${key}`;
  }

  private async publishInvalidation(target: SettingsTarget, key: string): Promise<void> {
    this.invalidate(target, key);
    await this.options.onChanged?.(key, target);
  }
}
