import { createHash } from "node:crypto";

const MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024;
const MAX_DEPTH = 24;

export type SnapshotChannelType = "category" | "text" | "voice" | "forum";

export interface SnapshotRole {
  readonly id: string;
  readonly name: string;
  readonly color: number;
  readonly permissions: string;
  readonly position: number;
  readonly hoist: boolean;
  readonly mentionable: boolean;
  readonly iconReference: string | null;
}

export interface SnapshotOverwrite {
  readonly targetId: string;
  readonly targetType: "role" | "member";
  readonly allow: string;
  readonly deny: string;
}

export interface SnapshotChannel {
  readonly id: string;
  readonly name: string;
  readonly type: SnapshotChannelType;
  readonly categoryId: string | null;
  readonly position: number;
  readonly topic: string | null;
  readonly slowmodeSeconds: number;
  readonly ageRestricted: boolean;
  readonly bitrate: number | null;
  readonly userLimit: number | null;
  readonly overwrites: readonly SnapshotOverwrite[];
}

export interface SnapshotEmoji {
  readonly id: string;
  readonly name: string;
  readonly imageReference: string | null;
  readonly animated: boolean;
}

export interface SnapshotMemberRoles {
  readonly memberId: string;
  readonly roleIds: readonly string[];
}

export interface SnapshotBan {
  readonly memberId: string;
  readonly reason: string | null;
}

export interface SnapshotContent {
  readonly guild: Readonly<{
    id: string;
    name: string;
    iconReference: string | null;
    bannerReference: string | null;
    verificationLevel: number;
    defaultNotifications: "all" | "mentions";
    systemChannelId: string | null;
    rulesChannelId: string | null;
  }>;
  readonly roles: readonly SnapshotRole[];
  readonly channels: readonly SnapshotChannel[];
  readonly emojis: readonly SnapshotEmoji[];
  readonly botSettings: Readonly<Record<string, unknown>>;
  readonly memberRoles: readonly SnapshotMemberRoles[];
  readonly bans: readonly SnapshotBan[];
}

export interface BackupSnapshot {
  readonly id: string;
  readonly schemaVersion: 1;
  readonly guildId: string;
  readonly createdAt: string;
  readonly content: SnapshotContent;
  readonly checksum: string;
}

export interface SnapshotValidation {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

export interface BackupRecord {
  readonly id: string;
  readonly automatic: boolean;
  readonly locked: boolean;
  readonly createdAt: number;
  readonly archiveReference: string;
}

export interface BackupDeletionPlan {
  readonly id: string;
  readonly backupId: string;
  readonly reason: "manual" | "rotation";
  readonly archiveReference: string;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "restore_backup_archive";
  }>;
}

export function canonicalizeSnapshotContent(content: SnapshotContent): string {
  return stableStringify(content);
}

export function checksumSnapshotContent(content: SnapshotContent): string {
  return createHash("sha256").update(canonicalizeSnapshotContent(content)).digest("hex");
}

export function sealSnapshot(
  input: Omit<BackupSnapshot, "checksum" | "schemaVersion">,
): BackupSnapshot {
  const snapshot: BackupSnapshot = {
    ...input,
    schemaVersion: 1,
    checksum: checksumSnapshotContent(input.content),
  };
  const validation = validateBackupSnapshot(snapshot);
  if (!validation.valid) {
    throw new Error(`Cannot seal invalid backup snapshot: ${validation.errors.join("; ")}`);
  }
  return snapshot;
}

export function parseBackupSnapshot(serialized: string): BackupSnapshot {
  if (new TextEncoder().encode(serialized).byteLength > MAX_SNAPSHOT_BYTES) {
    throw new Error(`Backup import exceeds the ${MAX_SNAPSHOT_BYTES}-byte limit.`);
  }
  let value: unknown;
  try {
    value = JSON.parse(serialized) as unknown;
  } catch {
    throw new Error("Backup import is not valid JSON.");
  }
  const validation = validateBackupSnapshot(value);
  if (!validation.valid) {
    throw new Error(`Invalid backup import: ${validation.errors.join("; ")}`);
  }
  return structuredClone(value as BackupSnapshot);
}

export function validateBackupSnapshot(value: unknown): SnapshotValidation {
  const errors: string[] = [];
  if (!isRecord(value)) {
    return { valid: false, errors: ["snapshot must be an object"] };
  }
  if (value["schemaVersion"] !== 1) errors.push("unsupported schemaVersion");
  if (!isBoundedId(value["id"])) errors.push("invalid snapshot id");
  if (!isBoundedId(value["guildId"])) errors.push("invalid guild id");
  if (typeof value["createdAt"] !== "string" || !Number.isFinite(Date.parse(value["createdAt"]))) {
    errors.push("invalid createdAt");
  }
  const content = value["content"];
  if (!isRecord(content)) {
    errors.push("content must be an object");
    return { valid: false, errors };
  }
  validateContent(content, errors);
  if (isRecord(content["guild"]) && content["guild"]["id"] !== value["guildId"]) {
    errors.push("guild id must match snapshot guildId");
  }
  if (errors.length === 0) {
    try {
      const expected = checksumSnapshotContent(content as unknown as SnapshotContent);
      if (value["checksum"] !== expected) {
        errors.push("snapshot checksum does not match content");
      }
    } catch {
      errors.push("snapshot content cannot be canonicalized safely");
    }
  }
  return { valid: errors.length === 0, errors };
}

export function planBackupDeletion(
  backup: BackupRecord,
  reason: BackupDeletionPlan["reason"],
): BackupDeletionPlan {
  if (backup.locked) {
    throw new Error("A locked backup cannot be deleted or rotated.");
  }
  if (
    !backup.id ||
    !backup.archiveReference ||
    !Number.isFinite(backup.createdAt) ||
    backup.createdAt < 0
  ) {
    throw new Error("Backup metadata is invalid.");
  }
  const id = `delete-backup:${backup.id}:${reason}`;
  return {
    id,
    backupId: backup.id,
    reason,
    archiveReference: backup.archiveReference,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback: "restore_backup_archive",
    },
  };
}

export function planBackupRotation(
  backups: readonly BackupRecord[],
  keepAutomatic: number,
): readonly BackupDeletionPlan[] {
  if (!Number.isInteger(keepAutomatic) || keepAutomatic < 1 || keepAutomatic > 100) {
    throw new Error("Automatic backup retention must be an integer from 1 to 100.");
  }
  const automatic = backups
    .filter((backup) => backup.automatic)
    .sort((left, right) => right.createdAt - left.createdAt);
  const candidates = automatic.slice(keepAutomatic).filter((backup) => !backup.locked);
  return candidates.map((backup) => planBackupDeletion(backup, "rotation"));
}

export function confirmBackupDeletion(
  plan: BackupDeletionPlan,
  confirmation: string,
): BackupDeletionPlan {
  if (confirmation !== plan.guard.confirmation) {
    throw new Error("Backup deletion requires its exact confirmation token.");
  }
  return plan;
}

function validateContent(content: Record<string, unknown>, errors: string[]): void {
  const guild = content["guild"];
  if (!isRecord(guild)) {
    errors.push("guild must be an object");
  } else {
    if (!isBoundedId(guild["id"])) errors.push("guild.id is invalid");
    if (!isBoundedString(guild["name"], 1, 100)) errors.push("guild.name is invalid");
    if (!isOptionalId(guild["iconReference"])) errors.push("guild.iconReference is invalid");
    if (!isOptionalId(guild["bannerReference"])) errors.push("guild.bannerReference is invalid");
    if (!isIntegerBetween(guild["verificationLevel"], 0, 4)) {
      errors.push("guild.verificationLevel is invalid");
    }
    if (guild["defaultNotifications"] !== "all" && guild["defaultNotifications"] !== "mentions") {
      errors.push("guild.defaultNotifications is invalid");
    }
  }

  const roles = boundedArray(content["roles"], 500, "roles", errors);
  const channels = boundedArray(content["channels"], 1_000, "channels", errors);
  const emojis = boundedArray(content["emojis"], 500, "emojis", errors);
  const memberRoles = boundedArray(content["memberRoles"], 50_000, "memberRoles", errors);
  const bans = boundedArray(content["bans"], 50_000, "bans", errors);

  const roleIds = validateRoles(roles, errors);
  validateChannels(channels, roleIds, errors);
  validateEmojis(emojis, errors);
  validateMemberRoles(memberRoles, roleIds, errors);
  validateBans(bans, errors);

  const settings = content["botSettings"];
  if (!isRecord(settings)) {
    errors.push("botSettings must be an object");
  } else {
    if (Object.keys(settings).length > 2_000) errors.push("botSettings has too many entries");
    for (const [key, setting] of Object.entries(settings)) {
      if (key.length > 191 || /(token|secret|password|webhook[_-]?url)/i.test(key)) {
        errors.push(`botSettings key "${key}" is not safe for an export`);
      }
      const validation = validateJsonValue(setting);
      if (validation !== null) errors.push(`botSettings.${key}: ${validation}`);
    }
  }
}

function validateRoles(roles: readonly unknown[], errors: string[]): Set<string> {
  const ids = new Set<string>();
  for (const [index, value] of roles.entries()) {
    if (!isRecord(value)) {
      errors.push(`roles[${index}] must be an object`);
      continue;
    }
    const id = value["id"];
    if (!isBoundedId(id)) errors.push(`roles[${index}].id is invalid`);
    else {
      if (ids.has(id)) errors.push(`roles contains duplicate id "${id}"`);
      ids.add(id);
    }
    if (!isBoundedString(value["name"], 1, 100)) errors.push(`roles[${index}].name is invalid`);
    if (!isIntegerBetween(value["color"], 0, 0xffffff))
      errors.push(`roles[${index}].color is invalid`);
    if (!isPermissionValue(value["permissions"]))
      errors.push(`roles[${index}].permissions is invalid`);
    if (!isIntegerBetween(value["position"], 0, 250_000))
      errors.push(`roles[${index}].position is invalid`);
    if (typeof value["hoist"] !== "boolean" || typeof value["mentionable"] !== "boolean") {
      errors.push(`roles[${index}] has invalid boolean flags`);
    }
    if (!isOptionalId(value["iconReference"]))
      errors.push(`roles[${index}].iconReference is invalid`);
  }
  return ids;
}

function validateChannels(
  channels: readonly unknown[],
  roleIds: ReadonlySet<string>,
  errors: string[],
): void {
  const ids = new Set<string>();
  for (const [index, value] of channels.entries()) {
    if (!isRecord(value)) {
      errors.push(`channels[${index}] must be an object`);
      continue;
    }
    const id = value["id"];
    if (!isBoundedId(id)) errors.push(`channels[${index}].id is invalid`);
    else {
      if (ids.has(id)) errors.push(`channels contains duplicate id "${id}"`);
      ids.add(id);
    }
    if (!isBoundedString(value["name"], 1, 100)) errors.push(`channels[${index}].name is invalid`);
    if (!["category", "text", "voice", "forum"].includes(String(value["type"]))) {
      errors.push(`channels[${index}].type is unsupported`);
    }
    if (!isOptionalId(value["categoryId"])) errors.push(`channels[${index}].categoryId is invalid`);
    if (!isIntegerBetween(value["position"], 0, 250_000))
      errors.push(`channels[${index}].position is invalid`);
    if (!isIntegerBetween(value["slowmodeSeconds"], 0, 21_600)) {
      errors.push(`channels[${index}].slowmodeSeconds is invalid`);
    }
    if (value["topic"] !== null && !isBoundedString(value["topic"], 0, 4_096)) {
      errors.push(`channels[${index}].topic is invalid`);
    }
    if (value["bitrate"] !== null && !isIntegerBetween(value["bitrate"], 8_000, 384_000)) {
      errors.push(`channels[${index}].bitrate is invalid`);
    }
    if (value["userLimit"] !== null && !isIntegerBetween(value["userLimit"], 0, 99)) {
      errors.push(`channels[${index}].userLimit is invalid`);
    }
    const overwrites = boundedArray(
      value["overwrites"],
      100,
      `channels[${index}].overwrites`,
      errors,
    );
    for (const [overwriteIndex, overwrite] of overwrites.entries()) {
      if (!isRecord(overwrite)) {
        errors.push(`channels[${index}].overwrites[${overwriteIndex}] is invalid`);
        continue;
      }
      if (
        !isBoundedId(overwrite["targetId"]) ||
        (overwrite["targetType"] === "role" && !roleIds.has(String(overwrite["targetId"])))
      ) {
        errors.push(`channels[${index}].overwrites[${overwriteIndex}].targetId is invalid`);
      }
      if (overwrite["targetType"] !== "role" && overwrite["targetType"] !== "member") {
        errors.push(`channels[${index}].overwrites[${overwriteIndex}].targetType is invalid`);
      }
      if (!isPermissionValue(overwrite["allow"]) || !isPermissionValue(overwrite["deny"])) {
        errors.push(`channels[${index}].overwrites[${overwriteIndex}] has invalid permissions`);
      }
    }
  }
  for (const [index, channel] of channels.entries()) {
    if (!isRecord(channel) || channel["categoryId"] === null) continue;
    if (!ids.has(String(channel["categoryId"]))) {
      errors.push(`channels[${index}].categoryId does not reference a snapshot channel`);
    }
  }
}

function validateEmojis(emojis: readonly unknown[], errors: string[]): void {
  const ids = new Set<string>();
  for (const [index, emoji] of emojis.entries()) {
    if (!isRecord(emoji) || !isBoundedId(emoji["id"]) || !isBoundedString(emoji["name"], 1, 100)) {
      errors.push(`emojis[${index}] is invalid`);
      continue;
    }
    if (ids.has(emoji["id"])) errors.push(`emojis has duplicate id "${emoji["id"]}"`);
    ids.add(emoji["id"] as string);
    if (!isOptionalId(emoji["imageReference"]) || typeof emoji["animated"] !== "boolean") {
      errors.push(`emojis[${index}] has invalid metadata`);
    }
  }
}

function validateMemberRoles(
  members: readonly unknown[],
  roleIds: ReadonlySet<string>,
  errors: string[],
): void {
  const ids = new Set<string>();
  for (const [index, value] of members.entries()) {
    if (!isRecord(value) || !isBoundedId(value["memberId"])) {
      errors.push(`memberRoles[${index}] is invalid`);
      continue;
    }
    const memberId = value["memberId"] as string;
    if (ids.has(memberId)) errors.push(`memberRoles has duplicate member "${memberId}"`);
    ids.add(memberId);
    const roles = boundedArray(value["roleIds"], 100, `memberRoles[${index}].roleIds`, errors);
    for (const roleId of roles) {
      if (!isBoundedId(roleId) || !roleIds.has(roleId as string)) {
        errors.push(`memberRoles[${index}] references unknown role "${String(roleId)}"`);
      }
    }
  }
}

function validateBans(bans: readonly unknown[], errors: string[]): void {
  const ids = new Set<string>();
  for (const [index, ban] of bans.entries()) {
    if (!isRecord(ban) || !isBoundedId(ban["memberId"])) {
      errors.push(`bans[${index}] is invalid`);
      continue;
    }
    const memberId = ban["memberId"] as string;
    if (ids.has(memberId)) errors.push(`bans has duplicate member "${memberId}"`);
    ids.add(memberId);
    if (ban["reason"] !== null && !isBoundedString(ban["reason"], 0, 512)) {
      errors.push(`bans[${index}].reason is invalid`);
    }
  }
}

function boundedArray(
  value: unknown,
  maximum: number,
  label: string,
  errors: string[],
): readonly unknown[] {
  if (!Array.isArray(value)) {
    errors.push(`${label} must be an array`);
    return [];
  }
  if (value.length > maximum) {
    errors.push(`${label} exceeds the maximum of ${maximum}`);
    return value.slice(0, maximum);
  }
  return value;
}

function validateJsonValue(value: unknown, depth = 0, seen = new Set<object>()): string | null {
  if (depth > MAX_DEPTH) return "value is nested too deeply";
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    if (typeof value === "number" && !Number.isFinite(value)) return "number must be finite";
    if (typeof value === "string" && value.length > 100_000) return "string is too long";
    return null;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return "cyclic value is not allowed";
    if (value.length > 10_000) return "array is too large";
    seen.add(value);
    for (const item of value) {
      const error = validateJsonValue(item, depth + 1, seen);
      if (error) return error;
    }
    seen.delete(value);
    return null;
  }
  if (isRecord(value)) {
    if (seen.has(value)) return "cyclic value is not allowed";
    if (Object.keys(value).length > 2_000) return "object has too many keys";
    seen.add(value);
    for (const [key, item] of Object.entries(value)) {
      if (key.length > 191) return "object key is too long";
      if (/(token|secret|password|webhook[_-]?url)/i.test(key)) {
        return `secret-bearing key "${key}" is not allowed`;
      }
      const error = validateJsonValue(item, depth + 1, seen);
      if (error) return error;
    }
    seen.delete(value);
    return null;
  }
  return "value is not JSON-compatible";
}

function stableStringify(value: unknown, seen = new Set<object>()): string {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new Error("Cyclic snapshot content.");
    seen.add(value);
    const result = `[${value.map((item) => stableStringify(item, seen)).join(",")}]`;
    seen.delete(value);
    return result;
  }
  if (isRecord(value)) {
    if (seen.has(value)) throw new Error("Cyclic snapshot content.");
    seen.add(value);
    const result = `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key], seen)}`)
      .join(",")}}`;
    seen.delete(value);
    return result;
  }
  throw new Error("Snapshot content is not JSON-compatible.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBoundedId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 191;
}

function isOptionalId(value: unknown): boolean {
  return value === null || isBoundedId(value);
}

function isBoundedString(value: unknown, minimum: number, maximum: number): value is string {
  return typeof value === "string" && value.length >= minimum && value.length <= maximum;
}

function isIntegerBetween(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
}

function isPermissionValue(value: unknown): boolean {
  return typeof value === "string" && /^\d{1,30}$/.test(value);
}
