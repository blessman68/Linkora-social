import { loadConfig } from "../config";

const original = process.env;
beforeEach(() => {
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgres://private-value" };
});
afterEach(() => {
  process.env = original;
  jest.restoreAllMocks();
});

it.each<[string, keyof ReturnType<typeof loadConfig>, number, number]>([
  ["MESSAGE_TTL_DAYS", "messageTtlDays", 7, 2_000_000],
  ["IDEMPOTENCY_TTL_HOURS", "idempotencyTtlHours", 24, 48_000_000],
  ["MAX_TIMESTAMP_SKEW", "maxTimestampSkew", 300, 2_147_483_647],
  ["SHUTDOWN_DRAIN_TIMEOUT_MS", "shutdownDrainTimeoutMs", 30_000, 2_147_478_647],
])("validates %s before startup", (name, key, fallback, max) => {
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  expect(loadConfig()[key]).toBe(fallback);
  for (const raw of ["", " ", "-1", "0", "1.5", "2ms", "Infinity", "NaN", String(max + 1)]) {
    process.env[name] = raw;
    expect(loadConfig).toThrow(new Error(`${name} must be an integer between 1 and ${max}`));
  }
  expect(error).not.toHaveBeenCalled();
  for (const value of [1, 42, max]) {
    process.env[name] = String(value);
    expect(loadConfig()[key]).toBe(value);
  }
});
