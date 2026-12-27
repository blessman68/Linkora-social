/**
 * Standalone migration runner for the DM relay service.
 *
 * Reads .sql files from the migrations/ directory, applies any that have
 * not yet been recorded in the schema_migrations table, and exits.
 *
 * Usage:
 *   tsx src/migrate.ts           # apply pending migrations
 *   tsx src/migrate.ts rollback  # undo the last applied migration
 */

import { Pool, PoolClient } from "pg";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { logger } from "./logger";

const MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");

interface Migration {
  filename: string;
  sql: string;
}

function loadMigrations(): Migration[] {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  return files.map((filename) => ({
    filename,
    sql: fs.readFileSync(path.join(MIGRATIONS_DIR, filename), "utf-8"),
  }));
}

async function ensureSchemaMigrationsTable(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function getAppliedMigrations(client: PoolClient): Promise<Set<string>> {
  const result = await client.query("SELECT filename FROM schema_migrations ORDER BY filename");
  return new Set(result.rows.map((r) => r.filename));
}

async function applyPending(client: PoolClient): Promise<number> {
  const migrations = loadMigrations();
  const applied = await getAppliedMigrations(client);
  let count = 0;

  for (const migration of migrations) {
    if (applied.has(migration.filename)) continue;

    logger.info({ migration: migration.filename }, "Applying migration");
    await client.query(migration.sql);
    await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [
      migration.filename,
    ]);
    count++;
  }

  return count;
}

async function rollbackLast(client: PoolClient): Promise<void> {
  const result = await client.query(
    "SELECT filename FROM schema_migrations ORDER BY filename DESC LIMIT 1"
  );

  if (result.rows.length === 0) {
    logger.info("No migrations to rollback");
    return;
  }

  const { filename } = result.rows[0];
  const migrations = loadMigrations();
  const migration = migrations.find((m) => m.filename === filename);

  if (!migration) {
    logger.error({ migration: filename }, "Migration file not found on disk — cannot rollback");
    throw new Error(`Missing migration file: ${filename}`);
  }

  logger.warn({ migration: filename }, "Rolling back migration (manual verification recommended)");

  await client.query("DELETE FROM schema_migrations WHERE filename = $1", [filename]);
}

export async function runMigrations(pool: Pool, rollback = false): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    // Serialize even the initial catalog creation. The next statement sees
    // the previous owner's commit, and transaction end releases the lock.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('linkora.dm-relay.migrations'))");
    await ensureSchemaMigrationsTable(client);
    let count = 0;
    if (rollback) {
      await rollbackLast(client);
    } else {
      count = await applyPending(client);
    }
    await client.query("COMMIT");
    return count;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  dotenv.config();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    logger.error("DATABASE_URL is not set");
    process.exit(1);
  }

  const pool = new Pool({ connectionString: databaseUrl });

  try {
    const rollback = process.argv[2] === "rollback";
    const count = await runMigrations(pool, rollback);
    if (!rollback) logger.info({ count }, "Migrations applied");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Migration failed:", err);
    process.exitCode = 1;
  });
}
