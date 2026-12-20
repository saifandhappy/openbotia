import { and, desc, eq } from "drizzle-orm";

import type {
  AuditEntry,
  SettingsActorKind,
  SettingsStore,
  SettingsTarget,
  SettingWrite,
} from "@openbotia/core";

import type { OpenBotiaDatabase } from "./database.js";
import { auditEntries, settings } from "./schema.js";

export class PostgresSettingsStore implements SettingsStore {
  private readonly db: OpenBotiaDatabase;

  constructor(db: OpenBotiaDatabase) {
    this.db = db;
  }

  async get(target: SettingsTarget, settingKey: string) {
    const [row] = await this.db
      .select({ value: settings.value })
      .from(settings)
      .where(
        and(
          eq(settings.botId, target.botId),
          eq(settings.guildId, BigInt(target.guildId)),
          eq(settings.scopeId, target.scopeId ?? ""),
          eq(settings.settingKey, settingKey),
        ),
      )
      .limit(1);
    return row?.value;
  }

  async write(change: SettingWrite): Promise<AuditEntry> {
    return this.db.transaction(async (transaction) => {
      await upsertSetting(transaction, change);
      const [entry] = await transaction.insert(auditEntries).values(toAuditRow(change)).returning();
      if (!entry) {
        throw new Error("The setting audit entry could not be created.");
      }
      return fromAuditRow(entry);
    });
  }

  async findAudit(target: SettingsTarget, id: string): Promise<AuditEntry | undefined> {
    const [row] = await this.db
      .select()
      .from(auditEntries)
      .where(and(targetCondition(target), eq(auditEntries.id, id)))
      .limit(1);
    return row ? fromAuditRow(row) : undefined;
  }

  async listAudit(target: SettingsTarget, settingKey?: string): Promise<readonly AuditEntry[]> {
    const condition =
      settingKey === undefined
        ? targetCondition(target)
        : and(targetCondition(target), eq(auditEntries.settingKey, settingKey));
    const rows = await this.db
      .select()
      .from(auditEntries)
      .where(condition)
      .orderBy(desc(auditEntries.createdAt));
    return rows.map(fromAuditRow);
  }

  async undo(change: SettingWrite, originalId: string): Promise<AuditEntry> {
    return this.db.transaction(async (transaction) => {
      const [original] = await transaction
        .select()
        .from(auditEntries)
        .where(and(targetCondition(change.target), eq(auditEntries.id, originalId)))
        .limit(1)
        .for("update");
      if (!original) {
        throw new Error(`Audit entry "${originalId}" was not found.`);
      }
      if (original.undoneAt) {
        throw new Error(`Audit entry "${originalId}" has already been undone.`);
      }

      await transaction
        .update(auditEntries)
        .set({ undoneAt: new Date() })
        .where(eq(auditEntries.id, original.id));
      await upsertSetting(transaction, change);
      const [entry] = await transaction.insert(auditEntries).values(toAuditRow(change)).returning();
      if (!entry) {
        throw new Error("The undo audit entry could not be created.");
      }
      return fromAuditRow(entry);
    });
  }
}

function targetCondition(target: SettingsTarget) {
  return and(
    eq(auditEntries.botId, target.botId),
    eq(auditEntries.guildId, BigInt(target.guildId)),
    eq(auditEntries.scopeId, target.scopeId ?? ""),
  );
}

type Transaction = Parameters<Parameters<OpenBotiaDatabase["transaction"]>[0]>[0];

async function upsertSetting(transaction: Transaction, change: SettingWrite): Promise<void> {
  await transaction
    .insert(settings)
    .values({
      botId: change.target.botId,
      guildId: BigInt(change.target.guildId),
      scopeId: change.target.scopeId ?? "",
      settingKey: change.settingKey,
      value: change.newValue,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [settings.botId, settings.guildId, settings.scopeId, settings.settingKey],
      set: {
        value: change.newValue,
        updatedAt: new Date(),
      },
    });
}

function toAuditRow(change: SettingWrite) {
  return {
    botId: change.target.botId,
    guildId: BigInt(change.target.guildId),
    scopeId: change.target.scopeId ?? "",
    settingKey: change.settingKey,
    oldValue: change.oldValue,
    newValue: change.newValue,
    actorId: change.actor.id,
    actorKind: change.actor.kind,
    source: change.source,
    batchId: change.batchId ?? null,
    undoOf: change.undoOf ?? null,
  };
}

type AuditRow = typeof auditEntries.$inferSelect;

function fromAuditRow(row: AuditRow): AuditEntry {
  return {
    id: row.id,
    botId: row.botId,
    guildId: row.guildId.toString(),
    ...(row.scopeId ? { scopeId: row.scopeId } : {}),
    settingKey: row.settingKey,
    oldValue: row.oldValue,
    newValue: row.newValue,
    actorId: row.actorId,
    actorKind: row.actorKind as SettingsActorKind,
    source: row.source,
    ...(row.batchId ? { batchId: row.batchId } : {}),
    ...(row.undoOf ? { undoOf: row.undoOf } : {}),
    createdAt: row.createdAt.toISOString(),
    ...(row.undoneAt ? { undoneAt: row.undoneAt.toISOString() } : {}),
  };
}
