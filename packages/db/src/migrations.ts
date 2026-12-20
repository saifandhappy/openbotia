import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Pool } from "pg";

export interface Migration {
  name: string;
  sql: string;
  checksum: string;
}

export interface MigrationRunnerOptions {
  directory?: string;
  lockId?: number;
  additionalDirectories?: readonly MigrationDirectory[];
}

export interface MigrationDirectory {
  directory: string;
  namePrefix?: string;
}

export interface MigrationQueryable {
  query(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: readonly Record<string, unknown>[] }>;
}

const MIGRATION_LOCK_ID = 0x4f50424f;
const REPOSITORY_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const MIGRATION_NAME = /^(?:[a-z0-9][a-z0-9_-]*\/)?\d{4}_[a-z0-9][a-z0-9_-]*\.sql$/u;

export async function loadMigrationPlan(
  options: MigrationRunnerOptions = {},
): Promise<readonly Migration[]> {
  const directory = options.directory ?? fileURLToPath(new URL("../migrations/", import.meta.url));
  const foundation = await loadMigrations(directory);
  const sources = options.additionalDirectories ?? (await discoverMigrationDirectories());
  // Keep the source filename in the ledger. Adding another module must never
  // renumber migrations already applied by a different worker.
  const extensions = await Promise.all(
    sources.map(({ directory, namePrefix }) => {
      const prefix = namePrefix ?? sanitizeMigrationName(basename(directory));
      return loadMigrations(directory, (name) => `${prefix}/${name}`);
    }),
  );
  return [...foundation, ...extensions.flat().sort(compareNames)];
}

export async function runMigrations(
  pool: Pick<Pool, "connect">,
  options: MigrationRunnerOptions = {},
): Promise<readonly string[]> {
  const migrations = await loadMigrationPlan(options);
  const client = await pool.connect();
  try {
    return await applyMigrations(
      {
        query: async (text, values) => client.query(text, values ? [...values] : []),
      },
      migrations,
      options.lockId ?? MIGRATION_LOCK_ID,
    );
  } finally {
    client.release();
  }
}

export async function applyMigrations(
  client: MigrationQueryable,
  migrations: readonly Migration[],
  lockId = MIGRATION_LOCK_ID,
): Promise<readonly string[]> {
  validateMigrationList(migrations);
  let lockAcquired = false;
  const applied: string[] = [];
  try {
    await client.query("SELECT pg_advisory_lock($1)", [lockId]);
    lockAcquired = true;
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        checksum text,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query("ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text");

    const result = await client.query("SELECT name, checksum FROM schema_migrations ORDER BY name");
    const declared = new Set(migrations.map((migration) => migration.name));
    const known = new Map<string, { original: string; checksum: string | null }>();
    for (const row of result.rows) {
      const original = String(row["name"]);
      // Earlier builds recorded each module's first file as 1000 + 10 * its
      // position in the directory listing. Keep those rows and verify their SQL.
      const legacy = /^1\d{2}0_([a-z0-9-]+)_(.+\.sql)$/u.exec(original);
      const alias = legacy && `${legacy[1]}/0001_${legacy[2]}`;
      const name = alias && declared.has(alias) && !declared.has(original) ? alias : original;
      if (known.has(name)) {
        throw new Error(`Duplicate migration history for "${name}".`);
      }
      known.set(name, {
        original,
        checksum: row["checksum"] === null ? null : String(row["checksum"]),
      });
    }
    const missing = [...known.keys()].filter((name) => !declared.has(name));
    if (missing.length > 0) {
      throw new Error(`Applied migrations are missing from the repository: ${missing.join(", ")}.`);
    }

    for (const migration of migrations) {
      const recorded = known.get(migration.name);
      if (recorded) {
        const knownChecksum = recorded.checksum;
        if (knownChecksum && knownChecksum !== migration.checksum) {
          throw new Error(
            `Migration "${migration.name}" changed after it was applied ` +
              `(${knownChecksum} !== ${migration.checksum}).`,
          );
        }
        if (knownChecksum === null) {
          await client.query("UPDATE schema_migrations SET checksum = $1 WHERE name = $2", [
            migration.checksum,
            recorded.original,
          ]);
        }
        continue;
      }

      await client.query("BEGIN");
      try {
        await client.query(migration.sql);
        await client.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [
          migration.name,
          migration.checksum,
        ]);
        await client.query("COMMIT");
        applied.push(migration.name);
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            `Migration "${migration.name}" failed and rollback also failed.`,
            { cause: rollbackError },
          );
        }
        throw new Error(
          `Migration "${migration.name}" failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error },
        );
      }
    }
    return applied;
  } finally {
    if (lockAcquired) {
      await client.query("SELECT pg_advisory_unlock($1)", [lockId]);
    }
  }
}

export async function loadMigrations(
  directory: string,
  nameFormatter?: (name: string, fileIndex: number) => string,
): Promise<readonly Migration[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort();

  const namedFiles = files.map((name, fileIndex) =>
    nameFormatter ? nameFormatter(name, fileIndex) : name,
  );

  for (const name of namedFiles) {
    if (!MIGRATION_NAME.test(name)) {
      throw new Error(
        `Migration "${name}" must look like 0001_descriptive-name.sql and use lowercase names.`,
      );
    }
  }

  const migrations = await Promise.all(
    namedFiles.map(async (name, fileIndex) => {
      const sourceName = files[fileIndex];
      if (!sourceName) {
        throw new Error(`Migration index ${fileIndex} is missing from "${directory}".`);
      }
      const sql = await readFile(join(directory, sourceName), "utf8");
      if (!sql.trim()) {
        throw new Error(`Migration "${name}" is empty.`);
      }
      return {
        name,
        sql,
        checksum: checksum(sql),
      };
    }),
  );
  validateMigrationList(migrations);
  return migrations;
}

export function checksumMigration(sql: string): string {
  return checksum(sql);
}

export async function discoverMigrationDirectories(
  root = REPOSITORY_ROOT,
): Promise<readonly MigrationDirectory[]> {
  const packages = await discoverSources(join(root, "packages"), new Set(["db"]));
  const categories = await subdirectories(join(root, "modules"));
  // The catalog uses customization and setup instead of the alternate implementations.
  const skipped = new Set(["persona", "setup-onboarding"]);
  const modules = await Promise.all(
    categories.map((category) => discoverSources(category, skipped)),
  );
  return [...packages, ...modules.flat()];
}

async function subdirectories(parent: string): Promise<string[]> {
  try {
    const entries = await readdir(parent, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(parent, entry.name))
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function discoverSources(
  parent: string,
  skipped: ReadonlySet<string>,
): Promise<readonly MigrationDirectory[]> {
  const result: MigrationDirectory[] = [];
  for (const directory of await subdirectories(parent)) {
    // Categories can change without changing a module's migration history.
    const name = basename(directory);
    if (skipped.has(name)) continue;
    const migrationDirectory = join(directory, "migrations");
    try {
      await readdir(migrationDirectory);
      result.push({
        directory: migrationDirectory,
        namePrefix: sanitizeMigrationName(name),
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }
  return result;
}

function sanitizeMigrationName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .replace(/-+/gu, "-");
}

function compareNames(left: Migration, right: Migration): number {
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
}

function validateMigrationList(migrations: readonly Migration[]): void {
  const names = new Set<string>();
  for (const migration of migrations) {
    if (!migration.name || names.has(migration.name)) {
      throw new Error(`Duplicate or empty migration name "${migration.name}".`);
    }
    if (!MIGRATION_NAME.test(migration.name)) {
      throw new Error(`Migration "${migration.name}" has an invalid name.`);
    }
    if (!migration.sql.trim()) {
      throw new Error(`Migration "${migration.name}" is empty.`);
    }
    if (checksum(migration.sql) !== migration.checksum) {
      throw new Error(`Migration "${migration.name}" has a checksum that does not match its SQL.`);
    }
    names.add(migration.name);
  }

  const ordered = [...migrations].sort(compareNames);
  if (migrations.some((migration, index) => migration.name !== ordered[index]?.name)) {
    throw new Error("Migrations must be supplied in filename order.");
  }
}

function checksum(sql: string): string {
  return createHash("sha256").update(sql).digest("hex");
}
