"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { Post } from "@/components/PostCard";

const STORAGE_KEY_PREFIX = "linkora_feed_";
const SNAPSHOT_REGISTRY_KEY = `${STORAGE_KEY_PREFIX}snapshots`;
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Hard ceilings for the browser storage consumed by persisted feed snapshots.
 * Long browsing sessions accumulate unbounded post arrays (and, across tabs,
 * multiple snapshots), which can exhaust the origin storage quota.
 */
export const FEED_STORAGE_LIMITS = {
  /** Maximum number of posts retained in a single persisted snapshot. */
  maxPostsPerSnapshot: 100,
  /** Approximate serialized size ceiling for a single snapshot (bytes). */
  maxSnapshotBytes: 128 * 1024,
  /** Maximum number of feed snapshots retained before the oldest is evicted. */
  maxRetainedSnapshots: 4,
} as const;

interface CachedFeed {
  posts: Post[];
  activeTab: "following" | "explore";
  scrollY: number;
  cursor: number | null;
  hasMore: boolean;
  timestamp: number;
}

/** Registry entry tracking one persisted snapshot so it can be evicted later. */
interface SnapshotRegistryEntry {
  key: string;
  timestamp: number;
}

function getStorageKey(tab: string): string {
  return `${STORAGE_KEY_PREFIX}${tab}`;
}

function isFeedSnapshotKey(key: string): boolean {
  return (
    key.startsWith(STORAGE_KEY_PREFIX) &&
    key !== SNAPSHOT_REGISTRY_KEY
  );
}

function readSnapshotRegistry(): SnapshotRegistryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SNAPSHOT_REGISTRY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is SnapshotRegistryEntry =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as SnapshotRegistryEntry).key === "string" &&
        typeof (entry as SnapshotRegistryEntry).timestamp === "number" &&
        isFeedSnapshotKey((entry as SnapshotRegistryEntry).key)
    );
  } catch {
    return [];
  }
}

function writeSnapshotRegistry(entries: SnapshotRegistryEntry[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SNAPSHOT_REGISTRY_KEY, JSON.stringify(entries));
  } catch {
    // registry persistence is best-effort; eviction still works per write
  }
}

function storageKeyExists(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function removeStorageKey(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore unavailable storage
  }
}

/**
 * Evict up to `count` snapshots, oldest first, never touching keys this
 * module does not own (unrelated localStorage entries are left intact).
 */
function evictOldestSnapshots(count: number, preserveKeys: Set<string>): number {
  if (typeof window === "undefined" || count <= 0) return 0;

  const registry = readSnapshotRegistry();
  const evictable = registry
    .filter(
      (entry) =>
        !preserveKeys.has(entry.key) &&
        entry.key !== SNAPSHOT_REGISTRY_KEY &&
        storageKeyExists(entry.key)
    )
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(0, count);

  if (evictable.length === 0) return 0;

  const evicted = new Set(evictable.map((entry) => entry.key));
  for (const key of evicted) {
    removeStorageKey(key);
  }
  writeSnapshotRegistry(registry.filter((entry) => !evicted.has(entry.key)));
  return evicted.length;
}

/**
 * Track a freshly written snapshot and enforce the retention cap: when the
 * registry holds more snapshots than allowed, the oldest ones are removed
 * from storage (feed-owned keys only).
 */
function registerSnapshot(key: string, timestamp: number) {
  if (typeof window === "undefined") return;

  // Drop stale registry rows (key already deleted) and any previous row for
  // this key, so the cap counts live snapshots only.
  const registry = readSnapshotRegistry().filter(
    (entry) => entry.key !== key && storageKeyExists(entry.key)
  );
  registry.push({ key, timestamp });

  while (registry.length > FEED_STORAGE_LIMITS.maxRetainedSnapshots) {
    registry.sort((a, b) => a.timestamp - b.timestamp);
    const oldest = registry.shift();
    if (!oldest || oldest.key === key) {
      if (oldest) registry.push(oldest);
      break;
    }
    removeStorageKey(oldest.key);
  }

  writeSnapshotRegistry(registry);
}

/**
 * Bound the post payload of a snapshot. The feed is newest-first, so the
 * oldest entries live at the tail and are the ones evicted.
 */
function boundSnapshotPosts(posts: Post[]): Post[] {
  if (!Array.isArray(posts)) return [];
  return posts.slice(0, FEED_STORAGE_LIMITS.maxPostsPerSnapshot);
}

/** Serialize a snapshot, dropping oldest posts until it fits the byte budget. */
function serializeWithinBudget(payload: CachedFeed): string {
  let posts = payload.posts;
  let serialized = JSON.stringify({ ...payload, posts });
  while (
    serialized.length > FEED_STORAGE_LIMITS.maxSnapshotBytes &&
    posts.length > 1
  ) {
    posts = posts.slice(0, Math.max(1, Math.floor(posts.length / 2)));
    serialized = JSON.stringify({ ...payload, posts });
  }
  return serialized;
}

export function readCachedFeed(tab: "following" | "explore"): CachedFeed | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(getStorageKey(tab));
    if (!raw) return null;
    const parsed: CachedFeed = JSON.parse(raw);
    if (Date.now() - parsed.timestamp > CACHE_TTL_MS) {
      localStorage.removeItem(getStorageKey(tab));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedFeed(tab: "following" | "explore", data: Omit<CachedFeed, "timestamp">) {
  if (typeof window === "undefined") return;
  const key = getStorageKey(tab);
  try {
    const payload: CachedFeed = {
      ...data,
      posts: boundSnapshotPosts(data.posts),
      timestamp: Date.now(),
    };
    const serialized = serializeWithinBudget(payload);

    try {
      localStorage.setItem(key, serialized);
    } catch {
      // Quota exceeded: evict every older retained snapshot (feed-owned keys
      // only) and retry once. If that still fails the write is dropped —
      // the active feed keeps living in component state, so it stays readable.
      evictOldestSnapshots(Number.POSITIVE_INFINITY, new Set([key]));
      try {
        localStorage.setItem(key, serialized);
      } catch {
        return;
      }
    }

    registerSnapshot(key, payload.timestamp);
  } catch {
    // storage full or unavailable — silently drop
  }
}

export function clearCachedFeed(tab: "following" | "explore") {
  if (typeof window === "undefined") return;
  const key = getStorageKey(tab);
  removeStorageKey(key);
  writeSnapshotRegistry(readSnapshotRegistry().filter((entry) => entry.key !== key));
}

export function useFeedPersistence(activeTab: "following" | "explore") {
  const [isOffline, setIsOffline] = useState(false);
  const [servedFromCache, setServedFromCache] = useState(false);
  const scrollRestoredRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOffline(!navigator.onLine);

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const restoreScroll = useCallback(() => {
    if (scrollRestoredRef.current) return;
    const cached = readCachedFeed(activeTab);
    if (cached && cached.scrollY > 0) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: cached.scrollY, behavior: "instant" });
      });
    }
    scrollRestoredRef.current = true;
  }, [activeTab]);

  useEffect(() => {
    scrollRestoredRef.current = false;
  }, [activeTab]);

  const persistFeed = useCallback(
    (data: { posts: Post[]; cursor: number | null; hasMore: boolean }) => {
      writeCachedFeed(activeTab, {
        ...data,
        activeTab,
        scrollY: typeof window !== "undefined" ? window.scrollY : 0,
      });
    },
    [activeTab]
  );

  const getCache = useCallback(() => readCachedFeed(activeTab), [activeTab]);

  const setServedFromCacheState = useCallback((val: boolean) => {
    setServedFromCache(val);
  }, []);

  return {
    isOffline,
    servedFromCache,
    setServedFromCache: setServedFromCacheState,
    restoreScroll,
    persistFeed,
    getCache,
    clearCache: useCallback(() => clearCachedFeed(activeTab), [activeTab]),
  };
}
