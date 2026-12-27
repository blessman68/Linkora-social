import { Database } from "../database";
import { CleanupService } from "../cleanup";

jest.mock("../logger", () => ({ logger: { info: jest.fn(), error: jest.fn() } }));

it("resumes interrupted batches and retains boundary and live messages", async () => {
  const cutoff = "2026-01-02T00:00:00.000001Z";
  const expired = Array.from({ length: 1003 }, (_, id) => ({ id, created: "2026-01-01" }));
  const live = [{ id: 1003, created: cutoff }, { id: 1004, created: "2026-01-03" }];
  const rows = [...expired, ...live];
  const batches: number[] = [];
  let snapshots = 0;
  let interrupt = true;
  const query = async (sql: string, params: unknown[]) => {
    if (sql.includes("AS cutoff")) {
      expect(params).toEqual([7]);
      snapshots++;
      return { rows: [{ cutoff }] };
    }
    expect(sql).toContain("created_at < $1");
    expect(sql).toMatch(/ORDER BY created_at, id\s+LIMIT \$2/);
    expect(params).toEqual([cutoff, 500]);
    if (interrupt && batches.length === 2) throw new Error("interrupted");
    const count = Math.min(500, rows.filter((row) => row.created < cutoff).length);
    rows.splice(0, count);
    batches.push(count);
    return { rowCount: count };
  };
  const db = Object.assign(Object.create(Database.prototype), { pool: { query } });
  db.deleteExpiredIdempotencyKeys = jest.fn().mockResolvedValue(0);
  const service = new CleanupService(db);
  const yields = jest.spyOn(global, "setImmediate");
  try {
    await expect(service.performCleanup()).rejects.toThrow("interrupted");
    expect(batches).toEqual([500, 500]);
    expect(yields).toHaveBeenCalledTimes(2);
    expect(rows).toEqual([...expired.slice(1000), ...live]);
    interrupt = false;
    await expect(service.performCleanup()).resolves.toBe(3);
    expect(snapshots).toBe(2);
    expect(rows).toEqual(live);
  } finally {
    yields.mockRestore();
  }
});
