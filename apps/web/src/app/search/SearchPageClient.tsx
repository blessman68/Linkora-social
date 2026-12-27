"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Post,
  getPostDate,
  getPostTipTotal,
} from "@/components/PostCard";
import { SearchResults } from "@/components/SearchResults";
import type { Profile } from "@/components/ProfileCard";
import SearchBar from "@/components/SearchBar";
import { useSearch } from "@/hooks/useSearch";

type Tab = "posts" | "profiles";
type Sort = "relevance" | "recent" | "most_tipped";

const INDEXER_API_URL = process.env.NEXT_PUBLIC_INDEXER_API_URL ?? "";

function readTab(value: string | null): Tab {
  return value === "profiles" ? "profiles" : "posts";
}

function readSort(value: string | null): Sort {
  if (value === "recent" || value === "most_tipped") return value;
  return "relevance";
}

function toDateStart(value: string): number | null {
  if (!value) return null;
  const time = new Date(`${value}T00:00:00`).getTime();
  return Number.isNaN(time) ? null : time;
}

function toDateEnd(value: string): number | null {
  if (!value) return null;
  const time = new Date(`${value}T23:59:59.999`).getTime();
  return Number.isNaN(time) ? null : time;
}

export function SearchPageClient() {
  const searchParams = useSearchParams();

  const query = searchParams.get("q") ?? "";
  const activeTab = readTab(searchParams.get("tab"));
  const sort = readSort(searchParams.get("sort"));
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";

  const { results, isLoading: loading, error, search, clearResults } = useSearch<Post | Profile>({
    endpoint: activeTab === "profiles" ? "/api/profiles/search" :
      INDEXER_API_URL ? "/api/search/posts" : "/api/search",
    resultKey: activeTab,
  });

  useEffect(() => {
    search(query);
    return clearResults;
  }, [clearResults, query, search]);

  const posts = activeTab === "posts" ? results as Post[] : [];
  const profiles = activeTab === "profiles" ? results as Profile[] : [];

  const [historyRevision, setHistoryRevision] = useState(0);

  useEffect(() => {
    const restoreSearch = () => setHistoryRevision((revision) => revision + 1);
    window.addEventListener("popstate", restoreSearch);
    return () => window.removeEventListener("popstate", restoreSearch);
  }, []);

  const updateParams = (updates: Record<string, string>) => {
    const next = new URLSearchParams(window.location.search);

    Object.entries(updates).forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });

    if (next.toString() === new URLSearchParams(window.location.search).toString()) return;
    const url = `/search?${next.toString()}`;
    if ("tab" in updates) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  };

  const submitSearch = (nextQuery: string) => {
    const next = new URLSearchParams(window.location.search);
    next.set("q", nextQuery);
    next.delete("from");
    next.delete("to");
    if (next.toString() !== new URLSearchParams(window.location.search).toString()) {
      window.history.pushState(null, "", `/search?${next.toString()}`);
    }
  };

  const visiblePosts = useMemo(() => {
    const fromTime = toDateStart(from);
    const toTime = toDateEnd(to);

    const filtered = posts.filter((post) => {
      const date = getPostDate(post);
      if (!date) return !fromTime && !toTime;
      const time = date.getTime();
      return (fromTime === null || time >= fromTime) && (toTime === null || time <= toTime);
    });

    if (sort === "recent") {
      return [...filtered].sort(
        (a, b) => (getPostDate(b)?.getTime() ?? 0) - (getPostDate(a)?.getTime() ?? 0)
      );
    }

    if (sort === "most_tipped") {
      return [...filtered].sort((a, b) => getPostTipTotal(b) - getPostTipTotal(a));
    }

    return filtered;
  }, [from, posts, sort, to]);

  const hasQuery = query.trim().length > 0;

  return (
    <div className="mx-auto max-w-5xl bg-background px-4 py-10 text-foreground">
      <div className="mb-8">
        <h1 className="mb-4 text-3xl font-bold text-foreground">Search</h1>
        <SearchBar
          key={JSON.stringify([query, activeTab, historyRevision])}
          onSearch={submitSearch}
          initialValue={query}
          placeholder="Search posts and profiles"
          className="w-full max-w-2xl"
        />
      </div>

      <div className="mb-6 flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center justify-between gap-4">
        <div className="flex rounded-lg border border-border bg-background p-1">
          <button
            type="button"
            onClick={() => updateParams({ tab: "posts" })}
            className={`rounded-md px-4 py-2 text-sm font-semibold ${activeTab === "posts" ? "bg-[var(--color-primary)] text-[var(--color-text-on-brand)]" : "text-[var(--text-muted)] hover:text-foreground"}`}
            aria-pressed={activeTab === "posts"}
          >
            Posts
          </button>
          <button
            type="button"
            onClick={() => updateParams({ tab: "profiles" })}
            className={`rounded-md px-4 py-2 text-sm font-semibold ${activeTab === "profiles" ? "bg-[var(--color-primary)] text-[var(--color-text-on-brand)]" : "text-[var(--text-muted)] hover:text-foreground"}`}
            aria-pressed={activeTab === "profiles"}
          >
            Profiles
          </button>
        </div>

        {activeTab === "posts" && (
          <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-center gap-3 w-full sm:w-auto">
            <label className="text-sm text-[var(--text-muted)]">
              Sort
              <select
                value={sort}
                onChange={(event) => updateParams({ sort: event.target.value })}
                className="ml-2 rounded-lg border border-border bg-background px-3 py-2 text-foreground"
              >
                <option value="relevance">Relevance</option>
                <option value="recent">Recent</option>
                <option value="most_tipped">Most Tipped</option>
              </select>
            </label>
            <label className="text-sm text-[var(--text-muted)]">
              From
              <input
                type="date"
                value={from}
                onChange={(event) => updateParams({ from: event.target.value })}
                className="ml-2 rounded-lg border border-border bg-background px-3 py-2 text-foreground"
              />
            </label>
            <label className="text-sm text-[var(--text-muted)]">
              To
              <input
                type="date"
                value={to}
                onChange={(event) => updateParams({ to: event.target.value })}
                className="ml-2 rounded-lg border border-border bg-background px-3 py-2 text-foreground"
              />
            </label>
          </div>
        )}
      </div>

      {hasQuery ? (
        <SearchResults
          tab={activeTab}
          query={query}
          posts={visiblePosts}
          profiles={profiles}
          loading={loading}
          error={error}
          onRetry={search}
        />
      ) : (
        <div className="rounded-lg border border-border bg-background p-8 text-center text-[var(--text-muted)]">
          Enter a search term to find posts and profiles.
        </div>
      )}
    </div>
  );
}
