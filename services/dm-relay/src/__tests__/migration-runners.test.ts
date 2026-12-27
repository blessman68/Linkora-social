import { randomUUID } from "crypto";
import { readdirSync } from "fs";
import { resolve } from "path";
import { Pool } from "pg";
import { runMigrations } from "../migrate";

jest.mock("../logger", () => ({ logger: { info: jest.fn(), error: jest.fn() } }));

// Use a dedicated PostgreSQL test instance with CREATEDB privileges.
const url = process.env.RELAY_TEST_DATABASE_URL;
const integration = url ? it : it.skip;

integration("serializes fresh runners and releases ownership on failure", async () => {
  const name = "relay_" + randomUUID().replace(/-/g, "");
  const admin = new Pool({ connectionString: url });
  try {
    await admin.query(`CREATE DATABASE ${name}`);
    const target = new URL(url!);
    target.pathname = "/" + name;
    const options = { connectionString: target.toString(), max: 1, lock_timeout: 2000 };
    const first = new Pool(options);
    const second = new Pool(options);
    try {
      const files = readdirSync(resolve(__dirname, "../../migrations"))
        .filter((file) => file.endsWith(".sql"))
        .sort();
      const counts = await Promise.all([runMigrations(first), runMigrations(second)]);
      expect(counts.sort((a, b) => a - b)).toEqual([0, files.length]);
      const records = await first.query("SELECT filename FROM schema_migrations ORDER BY filename");
      expect(records.rows.map((row) => row.filename)).toEqual(files);

      // Force the first migration to fail while building its indexes.
      await first.query("TRUNCATE schema_migrations; DROP TABLE dm_messages");
      await first.query("CREATE TABLE dm_messages (id integer)");
      await expect(runMigrations(first)).rejects.toMatchObject({ code: "42703" });
      await second.query("DROP TABLE dm_messages");
      await expect(runMigrations(second)).resolves.toBe(files.length);
    } finally {
      await Promise.all([first.end(), second.end()]);
      await admin.query(`DROP DATABASE ${name}`);
    }
  } finally {
    await admin.end();
  }
}, 15000);
