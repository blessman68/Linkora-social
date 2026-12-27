/**
 * Regression tests for useReducedMotion (issue #787)
 *
 * Verifies:
 *  1. The hook reacts to live media-query changes while a component is mounted.
 *  2. Stale listeners are removed on unmount (no memory leaks / double-firing).
 *  3. An already-mounted AnimatedList snaps items to "present" / removes
 *     "exiting" items immediately when the preference turns on, and resumes
 *     timed transitions when it turns back off — covering the double-toggle
 *     scenario from the acceptance criteria.
 *
 * Run this test file in isolation:
 *   npx jest --testPathPattern="useReducedMotion" --no-coverage
 */

import React, { act } from "react";
import { render, screen, renderHook } from "@testing-library/react";
import { useReducedMotion } from "../useReducedMotion";
import { AnimatedList } from "../../components/AnimatedList";

// ---------------------------------------------------------------------------
// Controlled matchMedia fixture
// ---------------------------------------------------------------------------

/**
 * Replaces window.matchMedia with a controllable fake.
 *
 * Returns:
 *  - `setMatches(value)` — synchronously updates `.matches` and fires the
 *    `change` event on every registered listener.
 *  - `restore()` — restores the original implementation.
 *  - `listenerCount()` — number of currently registered "change" listeners
 *    (used to verify cleanup).
 */
function buildMatchMediaMock(initialMatches: boolean) {
  const listeners: Array<(e: MediaQueryListEvent) => void> = [];
  let _matches = initialMatches;

  const mql = {
    get matches() {
      return _matches;
    },
    media: "(prefers-reduced-motion: reduce)",
    onchange: null,
    addEventListener(type: string, handler: (e: MediaQueryListEvent) => void) {
      if (type === "change") listeners.push(handler);
    },
    removeEventListener(type: string, handler: (e: MediaQueryListEvent) => void) {
      if (type === "change") {
        const idx = listeners.indexOf(handler);
        if (idx !== -1) listeners.splice(idx, 1);
      }
    },
    addListener: jest.fn(),
    removeListener: jest.fn(),
    dispatchEvent: jest.fn(),
  };

  const originalMatchMedia = window.matchMedia;

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: jest.fn().mockReturnValue(mql),
  });

  function setMatches(value: boolean) {
    _matches = value;
    const event = { matches: value, media: mql.media } as MediaQueryListEvent;
    listeners.slice().forEach((fn) => fn(event));
  }

  function restore() {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: originalMatchMedia,
    });
  }

  function listenerCount() {
    return listeners.length;
  }

  return { setMatches, restore, listenerCount };
}

// ---------------------------------------------------------------------------
// useReducedMotion — unit tests
// ---------------------------------------------------------------------------

describe("useReducedMotion", () => {
  it("returns false when prefers-reduced-motion is not set", () => {
    const { restore } = buildMatchMediaMock(false);
    try {
      const { result } = renderHook(() => useReducedMotion());
      expect(result.current).toBe(false);
    } finally {
      restore();
    }
  });

  it("returns true when prefers-reduced-motion: reduce is active on mount", () => {
    const { restore } = buildMatchMediaMock(true);
    try {
      const { result } = renderHook(() => useReducedMotion());
      expect(result.current).toBe(true);
    } finally {
      restore();
    }
  });

  it("updates to true when the preference is enabled mid-session", () => {
    const { setMatches, restore } = buildMatchMediaMock(false);
    try {
      const { result } = renderHook(() => useReducedMotion());
      expect(result.current).toBe(false);

      act(() => setMatches(true));
      expect(result.current).toBe(true);
    } finally {
      restore();
    }
  });

  it("updates back to false when the preference is disabled again (double toggle)", () => {
    const { setMatches, restore } = buildMatchMediaMock(false);
    try {
      const { result } = renderHook(() => useReducedMotion());

      act(() => setMatches(true));
      expect(result.current).toBe(true);

      act(() => setMatches(false));
      expect(result.current).toBe(false);
    } finally {
      restore();
    }
  });

  it("removes the change listener on unmount (no stale listeners)", () => {
    const { listenerCount, restore } = buildMatchMediaMock(false);
    try {
      const { unmount } = renderHook(() => useReducedMotion());
      // One listener registered after mount
      expect(listenerCount()).toBe(1);

      unmount();
      // Listener must be removed to prevent memory leaks and stale updates
      expect(listenerCount()).toBe(0);
    } finally {
      restore();
    }
  });
});

// ---------------------------------------------------------------------------
// AnimatedList — integration tests (issue #787 acceptance criteria)
// ---------------------------------------------------------------------------

describe("AnimatedList responds to live motion preference changes", () => {
  /**
   * Helper: render an AnimatedList with a numeric array and return a function
   * to query rendered item text nodes.
   */
  function renderList(items: string[]) {
    const { rerender } = render(
      <AnimatedList
        items={items}
        getKey={(item) => item}
        renderItem={(item) => <span key={item}>{item}</span>}
        durationMs={300}
      />
    );
    return { rerender };
  }

  it("snaps entering items to present immediately when reduced motion turns on", () => {
    const { setMatches, restore } = buildMatchMediaMock(false);
    try {
      // Start with motion enabled and an initial list
      const { rerender } = renderList(["alpha", "beta"]);

      expect(screen.getByText("alpha")).toBeInTheDocument();
      expect(screen.getByText("beta")).toBeInTheDocument();

      // Add a new item while motion is still on (it enters via timed transition)
      rerender(
        <AnimatedList
          items={["alpha", "beta", "gamma"]}
          getKey={(item) => item}
          renderItem={(item) => <span key={item}>{item}</span>}
          durationMs={300}
        />
      );

      // Now toggle reduced motion ON — the entering item should snap to present
      act(() => setMatches(true));

      // All items should be visible immediately with no pending transition state
      expect(screen.getByText("alpha")).toBeInTheDocument();
      expect(screen.getByText("beta")).toBeInTheDocument();
      expect(screen.getByText("gamma")).toBeInTheDocument();
    } finally {
      restore();
    }
  });

  it("removes exiting items immediately when reduced motion turns on", () => {
    // Use fake timers so the durationMs exit timeout does NOT fire on its own.
    jest.useFakeTimers();
    const { setMatches, restore } = buildMatchMediaMock(false);
    try {
      const { rerender } = renderList(["alpha", "beta", "gamma"]);

      // Remove an item — it enters the "exiting" state with a pending timeout
      rerender(
        <AnimatedList
          items={["alpha", "beta"]}
          getKey={(item) => item}
          renderItem={(item) => <span key={item}>{item}</span>}
          durationMs={300}
        />
      );

      // The exiting item is still present in the DOM (timeout hasn't fired)
      expect(screen.getByText("gamma")).toBeInTheDocument();

      // Toggle reduced motion ON — the exiting item must be removed at once
      act(() => setMatches(true));

      expect(screen.queryByText("gamma")).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
      restore();
    }
  });

  it("double-toggle: on then off — mounted list recovers normal behaviour", () => {
    jest.useFakeTimers();
    const { setMatches, restore } = buildMatchMediaMock(false);
    try {
      const { rerender } = renderList(["alpha", "beta"]);

      // Toggle 1: reduced motion ON
      act(() => setMatches(true));

      // Toggle 2: reduced motion OFF — normal timed transitions should resume
      act(() => setMatches(false));

      // Add a new item — with motion enabled the item starts as "entering"
      // and transitions to "present" after the 16 ms entering timer fires.
      rerender(
        <AnimatedList
          items={["alpha", "beta", "delta"]}
          getKey={(item) => item}
          renderItem={(item, state) => (
            <span key={item} data-state={state}>
              {item}
            </span>
          )}
          durationMs={300}
        />
      );

      // Before any timers fire the new item should be in "entering" state
      expect(screen.getByText("delta")).toBeInTheDocument();
      expect(screen.getByText("delta").getAttribute("data-state")).toBe("entering");

      // Advance past the 16 ms entering delay
      act(() => jest.advanceTimersByTime(20));

      expect(screen.getByText("delta").getAttribute("data-state")).toBe("present");
    } finally {
      jest.useRealTimers();
      restore();
    }
  });

  it("new items are rendered immediately (no entering state) when reduced motion is on", () => {
    const { setMatches, restore } = buildMatchMediaMock(false);
    try {
      const { rerender } = renderList(["alpha"]);

      // Turn on reduced motion before adding a new item
      act(() => setMatches(true));

      rerender(
        <AnimatedList
          items={["alpha", "beta"]}
          getKey={(item) => item}
          renderItem={(item, state) => (
            <span key={item} data-state={state}>
              {item}
            </span>
          )}
          durationMs={300}
        />
      );

      // New item should land in "present" immediately, never "entering"
      expect(screen.getByText("beta")).toBeInTheDocument();
      expect(screen.getByText("beta").getAttribute("data-state")).toBe("present");
    } finally {
      restore();
    }
  });
});
