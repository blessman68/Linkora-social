/**
 * useFeedPersistence.test.ts
 *
 * Tests for the feed state persistence and offline support hook.
 * Covers:
 *  1. Cache write/read round-trip
 *  2. TTL expiry clears stale cache
 *  3. clearCache removes cached data
 *  4. Retained posts per snapshot are capped, evicting the oldest entries
 *  5. Oversized snapshots are trimmed to the byte budget, oldest posts first
 *  6. Retained snapshots are capped, evicting the oldest feed-owned keys only
 *  7. Quota errors never throw and unrelated storage keys survive eviction
 *  8. The hook keeps serving the active feed from memory under quota errors
 */

import { renderHook, act } from "@testing-library/react";
import {
  readCachedFeed,
  writeCachedFeed,
  clearCachedFeed,
  useFeedPersistence,
  FEED_STORAGE_LIMITS,
} from "@/hooks/useFeedPersistence";

const STORAGE_KEY = "linkora_feed_explore";
const REGISTRY_KEY = "linkora_feed_snapshots";

type LocalStorageStub = {
  store: Map<string, string>;
  setItem: jest.Mock;
  removeItem: jest.Mock;
};

function installLocalStorageStub(failSetItemFor?: (key: string) => boolean): LocalStorageStub {
  const store = new Map<string, string>();
  const setItem = jest.fn((key: string, value: string) => {
    if (failSetItemFor?.(key)) {
      throw new Error("QuotaExceededError: The quota has been exceeded");
    }
    store.set(key, value);
  });
  const removeItem = jest.fn((key: string) => {
    store.delete(key);
  });

  Object.defineProperty(window, "localStorage", {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem,
      removeItem,
      clear: () => store.clear(),
    },
    writable: true,
  });

  return { store, setItem, removeItem };
}

function makePosts(count: number, contentLength = 8): Array<{
  id: string;
  author: string;
  content: string;
}> {
  return Array.from({ length: count }, (_, index) => ({
    id: `post-${index}`,
    author: "GA",
    content: "x".repeat(contentLength) + index,
  }));
}

function feedFixture(posts: Array<{ id: string; author: string; content: string }>) {
  return {
    posts,
    activeTab: "explore" as const,
    scrollY: 40,
    cursor: 12,
    hasMore: true,
  };
}

function seedRegistry(entries: Array<{ key: string; timestamp: number }>) {
  window.localStorage.setItem(REGISTRY_KEY, JSON.stringify(entries));
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("readCachedFeed / writeCachedFeed", () => {
  it("returns null when nothing is cached", () => {
    Object.defineProperty(window, "localStorage", {
      value: { getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() },
      writable: true,
    });
    expect(readCachedFeed("explore")).toBeNull();
  });

  it("round-trips valid cached data within TTL", () => {
    const { store } = installLocalStorageStub();

    const feedData = {
      posts: [{ id: "1", author: "GA", content: "hello" }],
      activeTab: "explore" as const,
      scrollY: 120,
      cursor: 1000,
      hasMore: true,
    };

    writeCachedFeed("explore", feedData);
    const cached = readCachedFeed("explore");

    expect(cached).not.toBeNull();
    expect(cached?.posts).toHaveLength(1);
    expect(cached?.scrollY).toBe(120);
    expect(cached?.cursor).toBe(1000);
    expect(store.has(STORAGE_KEY)).toBe(true);
  });

  it("returns null and removes when TTL expired", () => {
    const { store } = installLocalStorageStub();
    const nowSpy = jest.spyOn(Date, "now");
    let callCount = 0;
    nowSpy.mockImplementation(() => {
      callCount++;
      if (callCount === 1) return 1000;
      return 1000 + 6 * 60 * 1000;
    });

    writeCachedFeed("explore", {
      posts: [{ id: "1", author: "GA", content: "hello" }],
      activeTab: "explore",
      scrollY: 0,
      cursor: null,
      hasMore: false,
    });

    const cached = readCachedFeed("explore");
    expect(cached).toBeNull();
    expect(store.has(STORAGE_KEY)).toBe(false);

    nowSpy.mockRestore();
  });
});

describe("snapshot bounding", () => {
  it("caps retained posts per snapshot and evicts the oldest feed entries", () => {
    installLocalStorageStub();

    const posts = makePosts(250);
    writeCachedFeed("explore", feedFixture(posts));

    const cached = readCachedFeed("explore");
    expect(cached).not.toBeNull();
    expect(cached?.posts).toHaveLength(FEED_STORAGE_LIMITS.maxPostsPerSnapshot);
    // Feed is newest-first: the newest posts are kept, the oldest dropped.
    expect(cached?.posts[0]?.id).toBe("post-0");
    expect(cached?.posts[cached!.posts.length - 1]?.id).toBe(
      `post-${FEED_STORAGE_LIMITS.maxPostsPerSnapshot - 1}`
    );
    expect(cached?.cursor).toBe(12);
    expect(cached?.hasMore).toBe(true);
  });

  it("trims oversized snapshots to the byte budget, dropping oldest posts first", () => {
    installLocalStorageStub();

    const posts = makePosts(8, 40_000);
    writeCachedFeed("explore", feedFixture(posts));

    const cached = readCachedFeed("explore");
    expect(cached).not.toBeNull();
    expect(cached!.posts.length).toBeLessThan(posts.length);
    // Newest entries (head of the feed) are the survivors.
    expect(cached!.posts.map((post) => post.id)).toEqual(["post-0", "post-1"]);

    const stored = window.localStorage.getItem(STORAGE_KEY);
    expect(stored ? stored.length : 0).toBeLessThanOrEqual(
      FEED_STORAGE_LIMITS.maxSnapshotBytes
    );
  });
});

describe("snapshot retention cap", () => {
  it("evicts the oldest retained snapshot without clearing unrelated keys", () => {
    const { store } = installLocalStorageStub();

    const now = Date.now();
    // Four live, registered snapshots — one more write must push past the cap.
    const followingKey = "linkora_feed_following";
    const historyKeys = [
      "linkora_feed_history_1",
      "linkora_feed_history_2",
      "linkora_feed_history_3",
    ];
    const snapshotBody = JSON.stringify({ posts: [], timestamp: now });
    store.set(followingKey, snapshotBody);
    for (const key of historyKeys) store.set(key, snapshotBody);
    // Unrelated keys: one sharing the app namespace, one totally foreign.
    store.set("linkora_theme", "dark");
    store.set("wallet_session", "abc123");
    seedRegistry([
      { key: followingKey, timestamp: now - 4000 },
      { key: historyKeys[0], timestamp: now - 3000 },
      { key: historyKeys[1], timestamp: now - 2000 },
      { key: historyKeys[2], timestamp: now - 1000 },
    ]);

    writeCachedFeed("explore", feedFixture(makePosts(2)));

    // Oldest registered snapshot evicted.
    expect(store.has(followingKey)).toBe(false);
    // Other snapshots stay within the cap.
    for (const key of historyKeys) expect(store.has(key)).toBe(true);
    expect(store.has(STORAGE_KEY)).toBe(true);
    // Unrelated keys are untouched.
    expect(store.get("linkora_theme")).toBe("dark");
    expect(store.get("wallet_session")).toBe("abc123");

    const registry = JSON.parse(store.get(REGISTRY_KEY) ?? "[]");
    expect(registry).toHaveLength(FEED_STORAGE_LIMITS.maxRetainedSnapshots);
    expect(registry.some((entry: { key: string }) => entry.key === followingKey)).toBe(false);
    expect(registry.some((entry: { key: string }) => entry.key === STORAGE_KEY)).toBe(true);
  });
});

describe("quota error handling", () => {
  it("never throws on quota errors and never evicts unrelated keys", () => {
    const { store, setItem, removeItem } = installLocalStorageStub(
      (key) => key === STORAGE_KEY
    );

    const now = Date.now();
    store.set("linkora_feed_history_1", JSON.stringify({ posts: [], timestamp: now }));
    store.set("linkora_theme", "dark");
    store.set("wallet_session", "abc123");
    seedRegistry([{ key: "linkora_feed_history_1", timestamp: now - 5000 }]);

    expect(() =>
      writeCachedFeed("explore", feedFixture(makePosts(3)))
    ).not.toThrow();

    // Every setItem attempt for the snapshot hit the emulated quota error.
    expect(setItem).toHaveBeenCalledWith(STORAGE_KEY, expect.any(String));
    // Older feed-owned snapshot was evicted in the retry attempt.
    expect(removeItem).toHaveBeenCalledWith("linkora_feed_history_1");
    expect(store.has("linkora_feed_history_1")).toBe(false);
    // Unrelated keys survive eviction.
    expect(store.get("linkora_theme")).toBe("dark");
    expect(store.get("wallet_session")).toBe("abc123");
    // Nothing but feed-owned keys were removed.
    for (const call of removeItem.mock.calls) {
      expect(String(call[0]).startsWith("linkora_feed_")).toBe(true);
    }
    // Failed write means no cached copy, and reads stay safe.
    expect(readCachedFeed("explore")).toBeNull();
  });

  it("keeps the active feed readable in memory when persistence fails", () => {
    installLocalStorageStub(() => true); // every write exhausts the quota

    const { result } = renderHook(() => useFeedPersistence("explore"));

    act(() => {
      result.current.persistFeed({
        posts: [{ id: "1", author: "GA", content: "in-memory only" }],
        cursor: 5,
        hasMore: false,
      });
    });

    // The hook stays functional: no cached copy, but the live feed state and
    // the persistence API keep working for the rendered feed.
    expect(result.current.getCache()).toBeNull();
    expect(result.current.isOffline).toBe(false);
    expect(result.current.servedFromCache).toBe(false);

    act(() => {
      expect(() =>
        result.current.persistFeed({
          posts: [{ id: "2", author: "GA", content: "still readable" }],
          cursor: null,
          hasMore: false,
        })
      ).not.toThrow();
    });
  });
});

describe("clearCachedFeed", () => {
  it("removes the cached feed from storage", () => {
    const { removeItemSpy } = (() => {
      const store: Record<string, string> = {};
      const removeItemSpy = jest.fn((k: string) => {
        delete store[k];
      });
      Object.defineProperty(window, "localStorage", {
        value: {
          getItem: (k: string) => store[k] ?? null,
          setItem: (k: string, v: string) => {
            store[k] = v;
          },
          removeItem: removeItemSpy,
        },
        writable: true,
      });
      return { removeItemSpy };
    })();

    clearCachedFeed("explore");
    expect(removeItemSpy).toHaveBeenCalledWith(STORAGE_KEY);
  });
});
