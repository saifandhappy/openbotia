import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema.js";

export interface DatabaseConnection {
  db: ReturnType<typeof createDrizzleDatabase>;
  pool: Pool;
  close(): Promise<void>;
}

export function createDatabase(databaseUrl: string): DatabaseConnection {
  const pool = new Pool({
    connectionString: databaseUrl,
    application_name: "openbotia",
    max: 10,
  });
  const db = createDrizzleDatabase(pool);

  return {
    db,
    pool,
    close: async () => {
      await pool.end();
    },
  };
}

export function createDrizzleDatabase(pool: Pool) {
  return drizzle(pool, { schema });
}

export type OpenBotiaDatabase = ReturnType<typeof createDrizzleDatabase>;
