import { EventEmitter } from "node:events";
import { PoolConfig } from "pg";
import { InstrumentedPool } from "../instrumented-pool";
import { logger } from "../logger";
import { dbMetrics } from "../metrics";

jest.mock("../logger", () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));

describe("InstrumentedPool", () => {
  let pool: InstrumentedPool;
  let now: number;
  let duration: number;
  let connectionError: Error | undefined;
  let queryError: Error | undefined;
  const result = { rows: [{ one: 1 }] };

  // Use pg's real checkout queue with only the wire client replaced.
  class Client extends EventEmitter {
    _queryable = true;
    connect(done: (error?: Error) => void) {
      done(connectionError);
    }
    query(_text: unknown, _values: unknown, done: (err: unknown, value: unknown) => void) {
      now += duration;
      done(queryError, result);
    }
    end(done: () => void) {
      done();
    }
  }

  beforeEach(() => {
    jest.clearAllMocks();
    Object.values(dbMetrics).forEach((metric) => metric.reset());
    now = 0;
    duration = 3;
    connectionError = queryError = undefined;
    pool = new InstrumentedPool(50, {
      max: 1,
      Client: Client as unknown as PoolConfig["Client"],
    }, () => now);
  });
  afterEach(async () => { await pool.end(); });

  it("charges the sole connection's queue delay only to checkout", async () => {
    const held = await pool.connect();
    const pending = pool.query("SELECT 1");
    expect(pool.waitingCount).toBe(1);
    now += 500;
    held.release();
    await expect(pending).resolves.toBe(result);
    expect(dbMetrics.acquireMs.getValue()).toBe(500);
    expect(dbMetrics.queryMs.getValue()).toBe(3);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("reports slow prepared statements without SQL or parameters", async () => {
    duration = 100;
    await pool.query({ text: "SELECT $1", values: ["private"] });
    expect(logger.warn).toHaveBeenCalledWith({ dur: 100 }, "slow-query");
  });

  it("reports checkout failure without recording an execution", async () => {
    connectionError = new Error("connection reset");
    await expect(pool.query("SELECT 1")).rejects.toBe(connectionError);
    expect(dbMetrics.acquireFailures.getValue()).toBe(1);
    expect(dbMetrics.queries.getValue()).toBe(0);
    expect(dbMetrics.queryFailures.getValue()).toBe(0);
  });

  it("preserves the original execution failure", async () => {
    queryError = new Error("timeout");
    await expect(pool.query("SELECT 1")).rejects.toBe(queryError);
    expect(dbMetrics.acquireFailures.getValue()).toBe(0);
    expect(dbMetrics.queryFailures.getValue()).toBe(1);
    expect(logger.error).toHaveBeenCalledWith({ dur: 3 }, "query-error");
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
