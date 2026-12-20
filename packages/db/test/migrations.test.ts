import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

import { applyMigrations, checksumMigration, loadMigrationPlan } from "../src/migrations.js";
import type { MigrationQueryable } from "../src/migrations.js";

describe("migration runner", () => {
  it("runs migrations in a transaction and records their checksums", async () => {
    const queries: string[] = [];
    const client = recordingClient(queries);
    const sql = "CREATE TABLE durable (id integer PRIMARY KEY);";
    const migration = {
      name: "0001_durable.sql",
      sql,
      checksum: checksumMigration(sql),
    };

    await expect(applyMigrations(client, [migration])).resolves.toEqual(["0001_durable.sql"]);
    expect(queries).toContain("BEGIN");
    expect(queries).toContain(sql);
    expect(queries).toContain("COMMIT");
    expect(queries.at(-1)).toContain("pg_advisory_unlock");
  });

  it("rolls back failed migrations and never accepts a changed checksum", async () => {
    const failedQueries: string[] = [];
    const failed = recordingClient(failedQueries, "FAIL MIGRATION");
    const sql = "FAIL MIGRATION";
    const migration = {
      name: "0001_failure.sql",
      sql,
      checksum: checksumMigration(sql),
    };
    await expect(applyMigrations(failed, [migration])).rejects.toThrow("expected");
    expect(failedQueries).toContain("ROLLBACK");

    const changedSql = "CREATE TABLE changed (id integer);";
    const changed = recordingClient([], undefined, [
      { name: "0001_failure.sql", checksum: checksumMigration(sql) },
    ]);
    await expect(
      applyMigrations(changed, [
        {
          name: "0001_failure.sql",
          sql: changedSql,
          checksum: checksumMigration(changedSql),
        },
      ]),
    ).rejects.toThrow("changed after it was applied");
  });

  it("keeps the same ledger names when modules are added or removed", async () => {
    const plan = await loadMigrationPlan();
    const names = plan.map(({ name }) => name);
    expect(names.slice(0, 2)).toEqual(["0001_foundations.sql", "0002_foundation_contracts.sql"]);
    expect(names).toContain("ai/0001_ai_controls.sql");
    expect(names).toContain("antiraid/0001_antiraid.sql");
    expect(names.some((name) => /^(persona|setup-onboarding)\//u.test(name))).toBe(false);

    const sql = "SELECT 1";
    const checksum = checksumMigration(sql);
    const oldEntry = { name: "1050_antiraid_antiraid.sql", checksum };
    const current = { name: "antiraid/0001_antiraid.sql", sql, checksum };
    await expect(
      applyMigrations(recordingClient([], undefined, [oldEntry]), [current]),
    ).resolves.toEqual([]);
    await expect(applyMigrations(recordingClient([], undefined, [oldEntry]), [])).rejects.toThrow(
      "missing",
    );
  });

  it("installs the entire schema on PostgreSQL and safely runs again", async () => {
    const db = new PGlite();
    try {
      const client: MigrationQueryable = {
        async query(text, values) {
          if (values) return db.query<Record<string, unknown>>(text, [...values]);
          // SQL migration files can contain multiple statements.
          const results = await db.exec(text);
          return { rows: results.at(-1)?.rows ?? [] };
        },
      };
      const plan = await loadMigrationPlan();
      expect(await applyMigrations(client, plan)).toHaveLength(plan.length);
      expect(await applyMigrations(client, plan)).toEqual([]);
      await db.query("SELECT role_id, permission_key FROM fake_permission_grants");
    } finally {
      await db.close();
    }
  }, 30_000);
});

function recordingClient(
  queries: string[],
  failSql?: string,
  applied: readonly Record<string, unknown>[] = [],
): MigrationQueryable {
  return {
    async query(text) {
      queries.push(text);
      if (text.startsWith("SELECT name, checksum")) {
        return { rows: applied };
      }
      if (failSql && text === failSql) {
        throw new Error("expected migration failure");
      }
      return { rows: [] };
    },
  };
}
