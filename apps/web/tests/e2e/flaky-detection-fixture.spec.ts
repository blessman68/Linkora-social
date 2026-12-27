import { test, expect } from "@playwright/test";

/**
 * Deliberate fixtures for verifying flaky-test detection in CI.
 *
 * The suite is skipped unless E2E_FLAKY_FIXTURES=1, so ordinary PR and local
 * runs are untouched. Enable it via the "Run flaky-detection fixtures" input
 * of the Frontend E2E Tests workflow_dispatch run to verify that:
 *
 *   1. The clean-pass fixture stays green on its first attempt.
 *   2. The flaky fixture fails its first attempt and passes on retry, and the
 *      job summary lists it with its test name and project.
 *   3. The persistent-failure fixture stays red after every retry, and the
 *      runner exit status (a failed job) is preserved even though the summary
 *      step runs with `if: always()`.
 *
 * Keep these tests browser-free: they exercise runner bookkeeping, not UI
 * behaviour, and they must not depend on the mock servers.
 */

const fixturesEnabled = process.env.E2E_FLAKY_FIXTURES === "1";

test.describe("Flaky-detection fixtures", () => {
  test.skip(!fixturesEnabled, "set E2E_FLAKY_FIXTURES=1 to run these fixtures");

  test("clean pass fixture succeeds on the first attempt", () => {
    expect(2 + 2).toBe(4);
  });

  test("flaky fixture passes only on a retry attempt", () => {
    if (test.info().retry === 0) {
      throw new Error(
        "Deliberate first-attempt failure so this fixture only passes on retry"
      );
    }
    expect(test.info().retry).toBeGreaterThan(0);
  });

  test("persistent failure fixture fails every attempt", () => {
    throw new Error(
      "Deliberate persistent failure: the runner exit status must stay red"
    );
  });
});
