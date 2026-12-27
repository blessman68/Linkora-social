/**
 * DM relay configuration.
 *
 * Rate limiting
 * ─────────────
 * REDIS_URL                   — Shared Redis endpoint backing the HTTP and
 *                               WebSocket rate limiters. REQUIRED when
 *                               NODE_ENV=production; without it every replica
 *                               keeps its own counters and the effective limit
 *                               becomes RATE_LIMIT × replicaCount.
 * ALLOW_IN_MEMORY_RATE_LIMIT  — Explicit opt-out allowing the in-memory store
 *                               in production. Only safe for single-replica
 *                               deployments.
 */

import { resolveRateLimitEnv } from "@linkora/types/src/rate-limit-env";
import { getMaxMessageBytes } from "./validation";

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export function optionalInt(name: string, defaultValue: number): number {
  const raw = process.env[name];
  if (!raw) return defaultValue;
  const parsed = parseInt(raw, 10);
  if (isNaN(parsed)) throw new Error(`Invalid integer for ${name}: ${raw}`);
  return parsed;
}

function interval(name: string, fallback: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}`);
  }
  return value;
}

// Keep cutoff subtraction within the PostgreSQL timestamp range.
const MAX_RETENTION_DAYS = 2_000_000;
// Node clamps longer timers to 1 ms. Reserve the force-exit buffer as well.
export const FORCE_EXIT_BUFFER_MS = 5_000;
const MAX_DRAIN_MS = 2_147_483_647 - FORCE_EXIT_BUFFER_MS;

export function loadConfig() {
  // Throws when NODE_ENV=production and no shared rate-limit store is
  // configured, so a deployment can never silently run with per-replica limits.
  const rateLimitEnv = resolveRateLimitEnv("dm-relay");

  return {
    port: optionalInt("PORT", 3001),
    redisUrl: rateLimitEnv.redisUrl,
    nodeEnv: process.env.NODE_ENV || "development",
    databaseUrl: requireEnv("DATABASE_URL"),
    corsOrigin: process.env.CORS_ORIGIN?.split(",") || ["http://localhost:3000"],
    messageTtlDays: optionalInt("MESSAGE_TTL_DAYS", 7),
    maxTimestampSkew: optionalInt("MAX_TIMESTAMP_SKEW", 300),
    maxMessageBytes: getMaxMessageBytes(),
    stellarNetwork: process.env.STELLAR_NETWORK || "Testnet",
    idempotencyTtlHours: interval("IDEMPOTENCY_TTL_HOURS", 24, MAX_RETENTION_DAYS * 24),
    shutdownDrainTimeoutMs: interval("SHUTDOWN_DRAIN_TIMEOUT_MS", 30_000, MAX_DRAIN_MS),
  };
}
