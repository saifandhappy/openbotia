import type { JsonValue } from "./json.js";

export type SettingsActorKind = "system" | "member" | "api" | "assistant";

export interface SettingsTarget {
  botId: string;
  guildId: string;
  scopeId?: string;
}

export interface SettingsActor {
  id: string;
  kind: SettingsActorKind;
}

export interface AuditEntry {
  id: string;
  botId: string;
  guildId: string;
  scopeId?: string;
  settingKey: string;
  oldValue: JsonValue;
  newValue: JsonValue;
  actorId: string;
  actorKind: SettingsActorKind;
  source: string;
  batchId?: string;
  undoOf?: string;
  createdAt: string;
  undoneAt?: string;
}

export interface SettingWrite {
  target: SettingsTarget;
  settingKey: string;
  oldValue: JsonValue;
  newValue: JsonValue;
  actor: SettingsActor;
  source: string;
  batchId?: string;
  undoOf?: string;
}

export interface SettingsStore {
  get(target: SettingsTarget, settingKey: string): Promise<JsonValue | undefined>;
  write(change: SettingWrite): Promise<AuditEntry>;
  findAudit(target: SettingsTarget, id: string): Promise<AuditEntry | undefined>;
  listAudit(target: SettingsTarget, settingKey?: string): Promise<readonly AuditEntry[]>;
  undo(change: SettingWrite, originalId: string): Promise<AuditEntry>;
}

function targetKey(target: SettingsTarget, settingKey = ""): string {
  return `${target.botId}:${target.guildId}:${target.scopeId ?? ""}:${settingKey}`;
}

function auditKey(target: SettingsTarget, id: string): string {
  return `${targetKey(target)}#${id}`;
}

export class MemorySettingsStore implements SettingsStore {
  private readonly values = new Map<string, JsonValue>();
  private readonly audits = new Map<string, AuditEntry>();

  async get(target: SettingsTarget, settingKey: string): Promise<JsonValue | undefined> {
    const value = this.values.get(targetKey(target, settingKey));
    return value === undefined ? undefined : structuredClone(value);
  }

  async write(change: SettingWrite): Promise<AuditEntry> {
    this.values.set(targetKey(change.target, change.settingKey), structuredClone(change.newValue));
    const entry = this.createAudit(change);
    this.audits.set(auditKey(change.target, entry.id), entry);
    return structuredClone(entry);
  }

  async findAudit(target: SettingsTarget, id: string): Promise<AuditEntry | undefined> {
    const entry = this.audits.get(auditKey(target, id));
    return entry === undefined ? undefined : structuredClone(entry);
  }

  async listAudit(target: SettingsTarget, settingKey?: string): Promise<readonly AuditEntry[]> {
    const prefix = `${target.botId}:${target.guildId}:${target.scopeId ?? ""}:`;
    return [...this.audits.entries()]
      .filter(
        ([key, entry]) =>
          key.startsWith(prefix) && (settingKey === undefined || entry.settingKey === settingKey),
      )
      .map(([, entry]) => structuredClone(entry))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async undo(change: SettingWrite, originalId: string): Promise<AuditEntry> {
    const original = this.audits.get(auditKey(change.target, originalId));
    if (!original) {
      throw new Error(`Audit entry "${originalId}" was not found.`);
    }
    if (original.undoneAt) {
      throw new Error(`Audit entry "${originalId}" has already been undone.`);
    }

    original.undoneAt = new Date().toISOString();
    const entry = this.createAudit(change);
    this.values.set(targetKey(change.target, change.settingKey), structuredClone(change.newValue));
    this.audits.set(auditKey(change.target, entry.id), entry);
    return structuredClone(entry);
  }

  private createAudit(change: SettingWrite): AuditEntry {
    return {
      id: crypto.randomUUID(),
      botId: change.target.botId,
      guildId: change.target.guildId,
      ...(change.target.scopeId !== undefined ? { scopeId: change.target.scopeId } : {}),
      settingKey: change.settingKey,
      oldValue: structuredClone(change.oldValue),
      newValue: structuredClone(change.newValue),
      actorId: change.actor.id,
      actorKind: change.actor.kind,
      source: change.source,
      ...(change.batchId !== undefined ? { batchId: change.batchId } : {}),
      ...(change.undoOf !== undefined ? { undoOf: change.undoOf } : {}),
      createdAt: new Date().toISOString(),
    };
  }
}
