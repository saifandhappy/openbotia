import {
  bigint,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import type { JsonObject, JsonValue } from "@openbotia/core";

export const jobStatus = pgEnum("job_status", ["pending", "running", "completed", "failed"]);

export const bots = pgTable("bots", {
  id: uuid("id").primaryKey().defaultRandom(),
  applicationId: bigint("application_id", { mode: "bigint" }).notNull().unique(),
  name: varchar("name", { length: 100 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const guilds = pgTable(
  "guilds",
  {
    botId: uuid("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    guildId: bigint("guild_id", { mode: "bigint" }).notNull(),
    prefix: varchar("prefix", { length: 8 }).notNull().default(","),
    language: varchar("language", { length: 16 }).notNull().default("en"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.botId, table.guildId] }),
    index("guilds_left_at_idx").on(table.leftAt),
  ],
);

export const settings = pgTable(
  "settings",
  {
    botId: uuid("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    guildId: bigint("guild_id", { mode: "bigint" }).notNull(),
    scopeId: varchar("scope_id", { length: 64 }).notNull().default(""),
    settingKey: varchar("setting_key", { length: 191 }).notNull(),
    value: jsonb("value").$type<JsonValue>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.botId, table.guildId, table.scopeId, table.settingKey],
    }),
  ],
);

export const auditEntries = pgTable(
  "audit_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    botId: uuid("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    guildId: bigint("guild_id", { mode: "bigint" }).notNull(),
    scopeId: varchar("scope_id", { length: 64 }).notNull().default(""),
    settingKey: varchar("setting_key", { length: 191 }).notNull(),
    oldValue: jsonb("old_value").$type<JsonValue>().notNull(),
    newValue: jsonb("new_value").$type<JsonValue>().notNull(),
    actorId: varchar("actor_id", { length: 64 }).notNull(),
    actorKind: varchar("actor_kind", { length: 24 }).notNull(),
    source: varchar("source", { length: 64 }).notNull(),
    batchId: uuid("batch_id"),
    undoOf: uuid("undo_of"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (table) => [
    index("audit_entries_target_idx").on(table.botId, table.guildId, table.scopeId),
    index("audit_entries_setting_idx").on(
      table.botId,
      table.guildId,
      table.scopeId,
      table.settingKey,
    ),
    index("audit_entries_created_idx").on(table.createdAt),
  ],
);

export const scheduledJobs = pgTable(
  "scheduled_jobs",
  {
    id: varchar("id", { length: 191 }).primaryKey(),
    queue: varchar("queue", { length: 64 }).notNull(),
    type: varchar("type", { length: 128 }).notNull(),
    payload: jsonb("payload").$type<JsonObject>().notNull(),
    runAt: timestamp("run_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    status: jobStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    lastError: text("last_error"),
  },
  (table) => [
    index("scheduled_jobs_due_idx").on(table.status, table.runAt, table.leaseUntil),
    index("scheduled_jobs_queue_idx").on(table.queue, table.status),
  ],
);

export const moduleState = pgTable(
  "module_state",
  {
    botId: uuid("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    guildId: bigint("guild_id", { mode: "bigint" }).notNull(),
    moduleId: varchar("module_id", { length: 64 }).notNull(),
    enabled: integer("enabled").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.botId, table.guildId, table.moduleId] })],
);

export const fakePermissionGrants = pgTable(
  "fake_permission_grants",
  {
    botId: uuid("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    guildId: bigint("guild_id", { mode: "bigint" }).notNull(),
    roleId: bigint("role_id", { mode: "bigint" }).notNull(),
    permissionKey: varchar("permission_key", { length: 64 }).notNull(),
    grantedBy: varchar("granted_by", { length: 64 }).notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.botId, table.guildId, table.roleId, table.permissionKey],
    }),
    index("fake_permission_grants_roles_idx").on(table.botId, table.guildId, table.roleId),
  ],
);

export const entitlementGrants = pgTable(
  "entitlement_grants",
  {
    botId: uuid("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    subjectKind: varchar("subject_kind", { length: 16 }).notNull(),
    subjectId: varchar("subject_id", { length: 64 }).notNull(),
    tierId: varchar("tier_id", { length: 64 }).notNull(),
    source: varchar("source", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.botId, table.subjectKind, table.subjectId] }),
    index("entitlement_grants_expiry_idx").on(table.expiresAt),
  ],
);
