/**
 * useReputation.test.ts – includes regression test for issue #784
 *
 * Verifies that zero is preserved as a meaningful score and is never
 * conflated with missing data, and that pending / unavailable states are
 * represented separately.
 *
 * Focused run:
 *   pnpm --filter apps-web exec jest --no-coverage src/hooks/__tests__/useReputation.test.ts
 */

import { act, renderHook, waitFor } from "@testing-library/react";
import { ReputationData, useReputation } from "../useReputation";

const address = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

function makeReputation(score: number): ReputationData {
  return {
    user_address: address,
    score,
    posts_count: 0,
    tips_sent: 0,
    tips_received: 0,
    governance_votes: 0,
    last_computed_at: "2026-10-21T00:00:00.000Z",
    updated_ledger: 1,
  };
}

const reputation: ReputationData = makeReputation(725);

const mockFetch = jest.fn();
global.fetch = mockFetch;

describe("useReputation", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("returns null and does not fetch when the address is null", async () => {
    const { result } = renderHook(() => useReputation(null));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.reputation).toBeNull();
    expect(result.current.error).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("sets isLoading while the request is pending", async () => {
    let resolveRequest!: (value: Response) => void;
    mockFetch.mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      })
    );

    const { result } = renderHook(() => useReputation(address));
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      resolveRequest({ ok: true, json: async () => reputation } as Response);
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it("populates reputation when the request succeeds", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => reputation } as Response);

    const { result } = renderHook(() => useReputation(address));

    await waitFor(() => expect(result.current.reputation).toEqual(reputation));
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining(`/api/profiles/${address}/reputation`),
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(result.current.error).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it("sets an error and clears reputation when the request fails", async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 503 } as Response);

    const { result } = renderHook(() => useReputation(address));

    await waitFor(() => expect(result.current.error).toBe("Unable to load reputation (503)"));
    expect(result.current.reputation).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  // ── Regression tests for #784 ───────────────────────────────────────────────

  it("renders zero score as { kind: 'score', value: 0 } not as unavailable (#784)", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => makeReputation(0),
    } as Response);

    const { result } = renderHook(() => useReputation(address));

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // Zero is a meaningful confirmed score — not missing data.
    expect(result.current.reputationScore).toEqual({ kind: "score", value: 0 });
    expect(result.current.reputation?.score).toBe(0);
  });

  it("renders a positive score as { kind: 'score', value: N } (#784)", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => makeReputation(42),
    } as Response);

    const { result } = renderHook(() => useReputation(address));

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.reputationScore).toEqual({ kind: "score", value: 42 });
  });

  it("renders { kind: 'pending' } while the request is in-flight (#784)", async () => {
    let resolveRequest!: (value: Response) => void;
    mockFetch.mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      })
    );

    const { result } = renderHook(() => useReputation(address));

    // While still loading, score must be pending — not unavailable or zero.
    expect(result.current.reputationScore).toEqual({ kind: "pending" });

    await act(async () => {
      resolveRequest({ ok: true, json: async () => makeReputation(0) } as Response);
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it("renders { kind: 'unavailable' } when the request fails (#784)", async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 404 } as Response);

    const { result } = renderHook(() => useReputation(address));

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // A failed request is distinct from a confirmed zero.
    expect(result.current.reputationScore).toEqual({ kind: "unavailable" });
  });

  it("renders { kind: 'unavailable' } when no address is provided (#784)", async () => {
    const { result } = renderHook(() => useReputation(null));

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.reputationScore).toEqual({ kind: "unavailable" });
  });
});
