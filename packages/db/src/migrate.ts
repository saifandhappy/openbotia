import { createDatabase } from "./database.js";
import { runMigrations } from "./migrations.js";

const databaseUrl = process.env["DATABASE_URL"];
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to run migrations.");
}

const connection = createDatabase(databaseUrl);
try {
  const applied = await runMigrations(connection.pool);
  process.stdout.write(
    applied.length > 0
      ? `Applied migrations: ${applied.join(", ")}\n`
      : "Database migrations are already current.\n",
  );
} finally {
  await connection.close();
}
