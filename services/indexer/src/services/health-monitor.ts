/**
 * Health check orchestration for Kubernetes-style liveness / readiness / startup probes.
 *
 * Tracks process-level lifecycle state (started, shutting down) and runs
 * downstream dependency checks (database, Stellar RPC, event stream) with
 * latency measurements for the readiness probe.
 *
 * Backfill monitoring
 * ────────────────────
 * The monitor accepts an optional BackfillCoordinator reference. When present,
 * the health endpoint exposes:
 *   - backfill.status  — "healthy" | "backfilling" | "gap_too_large" | "circuit_open"
 *   - backfill.progress — processed / total ledger counts
 *
 * Rate limiter monitoring
 * ───────────────────────
 * The readiness payload reports which store backs the HTTP rate limiter:
 *   - rateLimiter.store  — "redis" (shared) | "memory" (per replica)
 *   - rateLimiter.shared — false means the limit is enforced per replica, so a
 *                          scaled deployment's effective limit is
 *                          `limit × replicaCount`. This marks the service
 *                          degraded on /health but does not fail readiness —
 *                          a single-replica deployment is still correct.
 */

import { schemaMismatch } from "../schema-version";
import { Pool } from "pg";
import type { RateLimitStoreStatus } from "@linkora/types/src/rate-limit-env";
import type { BackfillCoordinator, BackfillStatus, BackfillProgress } from "./backfill-coordinator";
import { getRateLimitStoreStatus } from "../middleware/rateLimit";

export interface DependencyCheck {
  status: "up" | "down";
  latencyMs: number;
}

interface DatabaseCheck extends DependencyCheck {
  reason?: "unsupported_schema" | "database_unreachable";
}

export interface EventStreamCheck {
  status: "connected" | "disconnected";
  lastEventAgo: string;
}

export interface BackfillHealthCheck {
  status: BackfillStatus;
  fromLedger?: number;
  toLedger?: number;
  processedLedgers: number;
  totalLedgers: number;
  consecutiveFailures: number;
}

export interface PoolHealthCheck {
  /** Total clients currently held by the pool (idle + in use). */
  totalCount: number;
  /** Clients not currently checked out. */
  idleCount: number;
  /** Queries waiting on a client because the pool is saturated. */
  waitingCount: number;
}

export interface ReadinessResult {
  ready: boolean;
  /**
   * True when the service is serving but running in a reduced-safety mode —
   * currently, when the rate limiter is not backed by a shared store.
   */
  degraded: boolean;
  checks: {
    database: DatabaseCheck;
    stellar_rpc: DependencyCheck;
    event_stream: EventStreamCheck;
    backfill: BackfillHealthCheck;
    pool: PoolHealthCheck;
    rateLimiter: RateLimitStoreStatus;
    redis?: DependencyCheck;
  };
}

export class HealthMonitor {
  private started = false;
  private startedAt: string | null = null;
  private shuttingDown = false;
  private lastEventAt: number | null = null;
  private backfillCoordinator: BackfillCoordinator | null = null;

  constructor(
    private db: Pool,
    private rpcUrl: string,
    /** Injectable for tests; defaults to the module-level limiter singleton. */
    private rateLimitStatus: () => RateLimitStoreStatus = getRateLimitStoreStatus,
    /** Optional Redis URL for connection health check. */
    private redisUrl: string | null = process.env.REDIS_URL ?? null
  ) {}

  /**
   * Attach a backfill coordinator so the health endpoint can report its status.
   * Call this after constructing both the monitor and the coordinator.
   */
  setBackfillCoordinator(coordinator: BackfillCoordinator): void {
    this.backfillCoordinator = coordinator;
  }

  markStarted(): void {
    if (this.started) return;
    this.started = true;
    this.startedAt = new Date().toISOString();
  }

  markShuttingDown(): void {
    this.shuttingDown = true;
  }

  recordEvent(): void {
    this.lastEventAt = Date.now();
  }

  isStarted(): boolean {
    return this.started;
  }

  getStartedAt(): string | null {
    return this.startedAt;
  }

  private async checkDatabase(): Promise<DatabaseCheck> {
    const start = Date.now();
    try {
      if (await schemaMismatch(this.db)) {
        return { status: "down", reason: "unsupported_schema", latencyMs: Date.now() - start };
      }
      return { status: "up", latencyMs: Date.now() - start };
    } catch {
      return { status: "down", reason: "database_unreachable", latencyMs: Date.now() - start };
    }
  }

  private async checkStellarRpc(): Promise<DependencyCheck> {
    const start = Date.now();
    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 3000);
      await fetch(this.rpcUrl, {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger", params: {} }),
      }).finally(() => clearTimeout(timeout));
      return { status: "up", latencyMs: Date.now() - start };
    } catch {
      return { status: "down", latencyMs: Date.now() - start };
    }
  }

  private async checkRedis(): Promise<DependencyCheck | undefined> {
    if (!this.redisUrl) return undefined;
    const start = Date.now();
    let client: import("ioredis").Redis | null = null;
    try {
      const { default: Redis } = await import("ioredis");
      client = new Redis(this.redisUrl, {
        connectTimeout: 3000,
        maxRetriesPerRequest: 0,
        enableReadyCheck: false,
        lazyConnect: true,
      });
      await client.connect();
      await client.ping();
      return { status: "up", latencyMs: Date.now() - start };
    } catch (err: unknown) {
      return {
        status: "down",
        latencyMs: Date.now() - start,
      };
    } finally {
      if (client) {
        try { await client.quit(); } catch { /* ignore */ }
      }
    }
  }

  private checkEventStream(): EventStreamCheck {
    if (this.lastEventAt === null) {
      return { status: "disconnected", lastEventAgo: "n/a" };
    }
    const secondsAgo = Math.floor((Date.now() - this.lastEventAt) / 1000);
    return { status: "connected", lastEventAgo: `${secondsAgo}s` };
  }

  private checkPool(): PoolHealthCheck {
    return {
      totalCount: this.db.totalCount,
      idleCount: this.db.idleCount,
      waitingCount: this.db.waitingCount,
    };
  }

  private checkBackfill(): BackfillHealthCheck {
    if (!this.backfillCoordinator) {
      return {
        status: "healthy",
        processedLedgers: 0,
        totalLedgers: 0,
        consecutiveFailures: 0,
      };
    }
    const p: BackfillProgress = this.backfillCoordinator.progress;
    return {
      status: p.status,
      fromLedger: p.fromLedger,
      toLedger: p.toLedger,
      processedLedgers: p.processedLedgers,
      totalLedgers: p.totalLedgers,
      consecutiveFailures: p.consecutiveFailures,
    };
  }

  async checkReadiness(): Promise<ReadinessResult> {
    const rateLimiter = this.rateLimitStatus();

    if (this.shuttingDown) {
      return {
        ready: false,
        degraded: !rateLimiter.shared,
        checks: {
          database: { status: "down", latencyMs: 0 },
          stellar_rpc: { status: "down", latencyMs: 0 },
          event_stream: { status: "disconnected", lastEventAgo: "n/a" },
          backfill: {
            status: "healthy",
            processedLedgers: 0,
            totalLedgers: 0,
            consecutiveFailures: 0,
          },
          pool: this.checkPool(),
          rateLimiter,
          ...(this.redisUrl ? { redis: { status: "down" as const, latencyMs: 0 } } : {}),
        },
      };
    }

    const [database, stellar_rpc, redis] = await Promise.all([
      this.checkDatabase(),
      this.checkStellarRpc(),
      this.checkRedis(),
    ]);
    const event_stream = this.checkEventStream();
    const backfill = this.checkBackfill();
    const pool = this.checkPool();

    // Not ready if circuit breaker is open or gap is too large.
    const backfillHealthy =
      backfill.status !== "circuit_open" && backfill.status !== "gap_too_large";
    const redisHealthy = !redis || redis.status === "up";
    const ready = database.status === "up" && stellar_rpc.status === "up" && backfillHealthy && redisHealthy;

    return {
      ready,
      // An unshared limiter is a real weakness in a scaled deployment, but it
      // is not a reason to pull the pod out of the load balancer.
      degraded: !rateLimiter.shared,
      checks: {
        database,
        stellar_rpc,
        event_stream,
        backfill,
        pool,
        rateLimiter,
        ...(redis ? { redis } : {}),
      },
    };
  }
}
