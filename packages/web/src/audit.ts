import type { AuditEntry } from "@openbotia/core";
import type { AuditEntryView, WebSetting } from "@openbotia/sdk";

export function serializeAuditEntry(
  entry: AuditEntry,
  settings: readonly WebSetting[],
): AuditEntryView {
  const sensitive =
    settings.find((setting) => setting.key === entry.settingKey)?.sensitive === true;
  return {
    id: entry.id,
    guildId: entry.guildId,
    settingKey: entry.settingKey,
    oldValue: sensitive ? "[redacted]" : entry.oldValue,
    newValue: sensitive ? "[redacted]" : entry.newValue,
    actor: {
      id: entry.actorId,
      kind: entry.actorKind,
    },
    source: entry.source,
    createdAt: entry.createdAt,
    ...(entry.batchId !== undefined ? { batchId: entry.batchId } : {}),
    ...(entry.undoOf !== undefined ? { undoOf: entry.undoOf } : {}),
    ...(entry.undoneAt !== undefined ? { undoneAt: entry.undoneAt } : {}),
  };
}
