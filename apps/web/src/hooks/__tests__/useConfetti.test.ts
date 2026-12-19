/**
 * useConfetti.test.ts – includes regression test for issue #788
 *
 * Verifies that animation resources and pending callbacks are disposed when
 * the triggering view unmounts, so a delayed celebration never overlaps the
 * next screen.
 *
 * Focused run:
 *   pnpm --filter apps-web exec jest --no-coverage src/hooks/__tests__/useConfetti.test.ts
 */

import { renderHook, act } from "@testing-library/react";
import { useConfetti } from "../useConfetti";

// Mock canvas-confetti so no real canvas operations run in jsdom.
const mockConfettiReset = jest.fn();
const mockConfetti = jest.fn();
// canvas-confetti exposes a .reset() method on the default export.
(mockConfetti as jest.Mock & { reset: jest.Mock }).reset = mockConfettiReset;

jest.mock("canvas-confetti", () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockConfetti(...args),
}));

// canvas-confetti's default export also carries static methods; expose reset.
jest.mock("canvas-confetti", () => {
  const fn = jest.fn((...args: unknown[]) => mockConfetti(...args));
  fn.reset = mockConfettiReset;
  return { __esModule: true, default: fn };
});

const SESSION_KEY = "linkora:confetti:first-tip-shown";

beforeEach(() => {
  mockConfetti.mockClear();
  mockConfettiReset.mockClear();
  sessionStorage.clear();
});

describe("useConfetti", () => {
  it("fires confetti on first call", async () => {
    const { result } = renderHook(() => useConfetti());

    await act(async () => {
      await result.current.fireConfetti();
    });

    // Two volleys should be fired (left + right origin)
    expect(mockConfetti).toHaveBeenCalledTimes(2);
  });

  it("does not fire confetti a second time in the same session", async () => {
    const { result } = renderHook(() => useConfetti());

    await act(async () => {
      await result.current.fireConfetti();
    });
    await act(async () => {
      await result.current.fireConfetti();
    });

    // Still only two calls total — second invocation is suppressed by session guard
    expect(mockConfetti).toHaveBeenCalledTimes(2);
  });

  it("sets the session key after first fire", async () => {
    const { result } = renderHook(() => useConfetti());

    await act(async () => {
      await result.current.fireConfetti();
    });

    expect(sessionStorage.getItem(SESSION_KEY)).toBe("1");
  });

  it("does not fire when session key is already set", async () => {
    sessionStorage.setItem(SESSION_KEY, "1");
    const { result } = renderHook(() => useConfetti());

    await act(async () => {
      await result.current.fireConfetti();
    });

    expect(mockConfetti).not.toHaveBeenCalled();
  });

  it("does not fire when prefers-reduced-motion is set", async () => {
    // Override matchMedia to report reduced motion
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }),
    });

    const { result } = renderHook(() => useConfetti());

    await act(async () => {
      await result.current.fireConfetti();
    });

    expect(mockConfetti).not.toHaveBeenCalled();
    // Session key should NOT be set when motion is reduced (no milestone recorded)
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });

  // ── Regression test for #788 ────────────────────────────────────────────────

  it("calls confetti.reset() on unmount to cancel pending animation frames (#788)", async () => {
    const { result, unmount } = renderHook(() => useConfetti());

    // Trigger a celebration so the confetti instance is stored in the ref.
    await act(async () => {
      await result.current.fireConfetti();
    });

    expect(mockConfetti).toHaveBeenCalledTimes(2);

    // Simulate the user navigating away (view unmounts).
    unmount();

    // reset() must have been called to cancel canvas frames and remove the element.
    expect(mockConfettiReset).toHaveBeenCalledTimes(1);
  });

  it("does not fire confetti when the view unmounts before the import resolves (#788)", async () => {
    // Clear session so the guard does not block.
    sessionStorage.clear();

    const { result, unmount } = renderHook(() => useConfetti());

    // Start the fire but do NOT await it yet — unmount first.
    const firePromise = result.current.fireConfetti();
    unmount();
    await act(async () => {
      await firePromise;
    });

    // The mount-guard check after the dynamic import must prevent confetti from firing.
    expect(mockConfetti).not.toHaveBeenCalled();
  });
});
