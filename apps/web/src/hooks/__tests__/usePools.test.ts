/**
 * usePools.test.ts – regression test for issue #782
 *
 * Verifies that pool selection remains stable by identifier when the list
 * is re-ordered (e.g. sorted by changing balances after a refresh), and that
 * the detail view is cleared if the selected pool disappears from the results.
 *
 * Focused run:
 *   pnpm --filter apps-web exec jest --no-coverage "src/hooks/__tests__/usePools.test.ts"
 */

import { act, renderHook, waitFor } from "@testing-library/react";
import { useAllPools } from "../usePools";
import type { PoolData } from "../usePools";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const poolA: PoolData = {
  pool_id: "alpha",
  token: "GDQOE23CFSUMSVQK4Y5JHPPYK73VYCNHZHA7ENKCV37P6SUEO6XQBKPP",
  balance: BigInt("1000"),
  admins: ["GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN"],
  threshold: 1,
};

const poolB: PoolData = {
  pool_id: "beta",
  token: "GDQOE23CFSUMSVQK4Y5JHPPYK73VYCNHZHA7ENKCV37P6SUEO6XQBKPP",
  balance: BigInt("2000"),
  admins: ["GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN"],
  threshold: 1,
};

// ── Mock contractGetAllPools ──────────────────────────────────────────────────

// We control the async contract calls via a replaceable implementation.
let contractResults: PoolData[] = [poolA, poolB];

jest.mock("../usePools", () => {
  const actual = jest.requireActual("../usePools");

  // Override contractGetAllPools with a controllable mock.
  const contractGetAllPools = jest.fn(async () => contractResults);
  const contractGetPool = jest.fn(
    async (id: string) => contractResults.find((p: PoolData) => p.pool_id === id) ?? null
  );

  return {
    ...actual,
    contractGetAllPools,
    contractGetPool,
  };
});

// ── Tests ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  contractResults = [poolA, poolB];
});

describe("useAllPools – stable selection by pool identifier (#782)", () => {
  it("tracks selection by pool_id so re-ordering preserves the choice", async () => {
    const { result } = renderHook(() => useAllPools());

    // Wait for initial load: [poolA, poolB]
    await waitFor(() => expect(result.current.state).toBe("success"));
    expect(result.current.pools.map((p) => p.pool_id)).toEqual(["alpha", "beta"]);

    // Select poolA by its stable identifier.
    act(() => {
      result.current.selectPool("alpha");
    });
    expect(result.current.selectedPoolId).toBe("alpha");
    expect(result.current.selectedPool?.pool_id).toBe("alpha");

    // Refresh returns the list in reversed order (beta first – simulates a
    // sort-by-balance change where beta's balance grew).
    contractResults = [poolB, poolA];
    await act(async () => {
      await result.current.refresh();
    });

    // The list order changed, but the selection still points to alpha.
    expect(result.current.pools.map((p) => p.pool_id)).toEqual(["beta", "alpha"]);
    expect(result.current.selectedPoolId).toBe("alpha");
    expect(result.current.selectedPool?.pool_id).toBe("alpha");
  });

  it("clears the selection when the selected pool disappears after a refresh", async () => {
    const { result } = renderHook(() => useAllPools());

    await waitFor(() => expect(result.current.state).toBe("success"));

    // Select poolA.
    act(() => {
      result.current.selectPool("alpha");
    });
    expect(result.current.selectedPoolId).toBe("alpha");

    // Refresh returns only poolB — poolA has been removed.
    contractResults = [poolB];
    await act(async () => {
      await result.current.refresh();
    });

    // Selection must be cleared because the pool no longer exists.
    expect(result.current.selectedPoolId).toBeNull();
    expect(result.current.selectedPool).toBeNull();
  });

  it("keeps unrelated selections untouched when only another pool is removed", async () => {
    const { result } = renderHook(() => useAllPools());

    await waitFor(() => expect(result.current.state).toBe("success"));

    // Select poolB.
    act(() => {
      result.current.selectPool("beta");
    });

    // Refresh removes poolA but keeps poolB.
    contractResults = [poolB];
    await act(async () => {
      await result.current.refresh();
    });

    // poolB still exists; selection should be preserved.
    expect(result.current.selectedPoolId).toBe("beta");
    expect(result.current.selectedPool?.pool_id).toBe("beta");
  });
});
