import { performance } from "node:perf_hooks";
import { Pool, PoolClient, PoolConfig } from "pg";
import { logger } from "./logger";
import { dbMetrics } from "./metrics";

type ConnectCallback = Parameters<Pool["connect"]>[0];

export class InstrumentedPool extends Pool {
  constructor(
    slowQueryThresholdMs: number,
    config?: PoolConfig,
    private readonly now = () => performance.now()
  ) {
    super(config);
    // Install once per physical connection, including clients used in transactions.
    // Keep pg's own pool.query release and error handling intact.
    this.on("connect", (client) => {
      client.query = new Proxy(client.query, {
        apply: (query, receiver, args) => {
          const start = this.now();
          const finish = (error?: unknown) => {
            const dur = this.now() - start;
            dbMetrics.queryMs.inc(dur);
            dbMetrics.queries.inc();
            if (error) {
              dbMetrics.queryFailures.inc();
              logger.error({ dur }, "query-error");
            } else if (dur > slowQueryThresholdMs) {
              logger.warn({ dur }, "slow-query");
            }
          };
          const last = args.length - 1;
          const callback = args[last];
          if (typeof callback === "function") {
            args[last] = (error: unknown, ...values: unknown[]) => {
              finish(error);
              return callback(error, ...values);
            };
          }
          try {
            const result: unknown = Reflect.apply(query, receiver, args);
            if (result instanceof Promise) {
              result.then(() => finish(), finish);
            }
            return result;
          } catch (error) {
            finish(error);
            throw error;
          }
        },
      });
    });
  }

  override connect(): Promise<PoolClient>;
  override connect(callback: ConnectCallback): void;
  override connect(callback?: ConnectCallback): Promise<PoolClient> | void {
    const start = this.now();
    const record = (error?: unknown) => {
      const dur = this.now() - start;
      dbMetrics.acquireMs.inc(dur);
      dbMetrics.acquisitions.inc();
      if (error) {
        dbMetrics.acquireFailures.inc();
        logger.error({ dur }, "pool-acquire-error");
      }
    };
    if (callback) {
      return super.connect((error, client, release) => {
        record(error);
        callback(error, client, release);
      });
    }
    const result = super.connect();
    result.then(() => record(), record);
    return result;
  }
}
