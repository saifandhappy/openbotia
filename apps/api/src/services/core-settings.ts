import type {
  AuditEntry,
  JsonValue,
  SettingsActor,
  SettingsRegistry,
  SettingsTarget,
} from "@openbotia/core";
import type {
  AuditEntryView,
  ManifestDocument,
  SettingUpdateInput,
  SettingValueResponse,
  WebSetting,
} from "@openbotia/sdk";
import { serializeAuditEntry } from "@openbotia/web";

import type { SettingsService, TenantContext } from "../domain.js";
import { ApiHttpError, conflict, tenantNotFound } from "../errors.js";
import { sha256 } from "../security/crypto.js";

export class CoreSettingsService implements SettingsService {
  readonly available = true;
  private readonly registry: SettingsRegistry;
  private readonly document: ManifestDocument;
  private readonly settings = new Map<string, WebSetting>();

  constructor(registry: SettingsRegistry, document: ManifestDocument) {
    this.registry = registry;
    this.document = document;
    for (const module of document.modules) {
      for (const setting of module.settings) {
        this.settings.set(setting.key, setting);
      }
    }
  }

  manifest() {
    return {
      schemaVersion: 1 as const,
      modules: this.document.modules.map((module) => ({
        id: module.id,
        settings: module.settings.map(({ key, permission, sensitive }) => ({
          key,
          ...(permission !== undefined ? { permission } : {}),
          sensitive,
        })),
      })),
    };
  }

  async read(context: TenantContext, key: string): Promise<SettingValueResponse> {
    const definition = this.requireSetting(key);
    const target = settingsTarget(context);
    const value = definition.sensitive ? null : await this.registry.get(target, key);
    if (value !== null && !isJsonValue(value)) {
      throw new ApiHttpError(
        500,
        "setting_not_serializable",
        "The stored setting cannot be returned by the API.",
        { expose: false },
      );
    }
    const rawValue = definition.sensitive ? "__redacted__" : JSON.stringify(value);
    return {
      key,
      value,
      sensitive: definition.sensitive,
      source: definition.sensitive
        ? "unknown"
        : deepEqual(value, definition.defaultValue)
          ? "default"
          : "stored",
      version: sha256(rawValue),
    };
  }

  async update(
    context: TenantContext,
    key: string,
    input: SettingUpdateInput,
  ): Promise<SettingValueResponse> {
    const definition = this.requireSetting(key);
    if (definition.sensitive) {
      throw new ApiHttpError(
        400,
        "sensitive_setting_unavailable",
        "Sensitive settings require an encrypted settings integration and cannot be written here.",
      );
    }
    if (input.reason !== undefined) {
      throw new ApiHttpError(
        422,
        "audit_reason_unavailable",
        "Audit reasons require the audit schema integration and are not yet supported.",
        { field: "reason" },
      );
    }
    const current = await this.read(context, key);
    if (current.version !== input.expectedVersion) {
      throw conflict("The setting changed after it was loaded. Reload it before saving.");
    }
    const entry = await this.registry.set(settingsTarget(context), key, input.value, {
      actor: settingsActor(context),
      source: context.source,
    });
    return {
      ...current,
      value: entry.newValue,
      source: "stored",
      version: sha256(JSON.stringify(entry.newValue)),
    };
  }

  async audit(
    context: TenantContext,
    filter: { settingKey?: string; source?: string; cursor?: string; limit: number },
  ): Promise<readonly AuditEntryView[]> {
    if (filter.settingKey) {
      this.requireSetting(filter.settingKey);
    }
    const settings = [...this.settings.values()];
    let entries: readonly AuditEntry[] = await this.registry.listAudit(
      settingsTarget(context),
      filter.settingKey,
    );
    if (filter.source !== undefined) {
      entries = entries.filter((entry) => entry.source === filter.source);
    }
    if (filter.cursor !== undefined) {
      const index = entries.findIndex((entry) => entry.id === filter.cursor);
      if (index >= 0) {
        entries = entries.slice(index + 1);
      }
    }
    return entries.slice(0, filter.limit).map((entry) => serializeAuditEntry(entry, settings));
  }

  async undo(
    context: TenantContext,
    id: string,
    expectedCreatedAt: string,
  ): Promise<AuditEntryView> {
    const entries = await this.registry.listAudit(settingsTarget(context));
    const original = entries.find((entry) => entry.id === id);
    if (!original) {
      throw tenantNotFound();
    }
    if (original.createdAt !== expectedCreatedAt) {
      throw conflict("The audit entry changed after it was loaded. Reload it before undoing.");
    }
    const definition = this.requireSetting(original.settingKey);
    this.requireSettingWritePermission(definition, context);
    if (definition.sensitive) {
      throw new ApiHttpError(
        400,
        "sensitive_setting_unavailable",
        "Sensitive setting changes cannot be undone through this API.",
      );
    }
    const currentValue = await this.registry.get(settingsTarget(context), original.settingKey);
    if (!deepEqual(currentValue, original.newValue)) {
      throw conflict(
        "The current setting no longer matches this audit entry. Reload the newer state before undoing.",
      );
    }
    const entry = await this.registry.undo(settingsTarget(context), id, {
      actor: settingsActor(context),
      source: context.source,
    });
    return serializeAuditEntry(entry, [...this.settings.values()]);
  }

  requireSetting(key: string): WebSetting {
    const setting = this.settings.get(key);
    if (!setting) {
      throw new ApiHttpError(404, "setting_not_found", "The setting was not found.");
    }
    return setting;
  }

  private requireSettingWritePermission(setting: WebSetting, context: TenantContext): void {
    const permission = setting.permission ?? "manage_server";
    const allowed =
      permission === "manage_server"
        ? context.privileges.manageServer
        : permission === "administrator"
          ? context.privileges.administrator
          : permission === "owner"
            ? context.privileges.owner
            : false;
    if (!allowed) {
      throw new ApiHttpError(
        403,
        "permission_denied",
        `The "${permission}" permission is required to undo this setting.`,
      );
    }
  }
}

function settingsTarget(context: TenantContext): SettingsTarget {
  return { botId: context.botId, guildId: context.guildId };
}

function settingsActor(context: TenantContext): SettingsActor {
  return { id: context.actor.id, kind: context.actor.kind };
}

function deepEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  if (typeof value !== "object") {
    return false;
  }
  return Object.values(value).every(isJsonValue);
}
