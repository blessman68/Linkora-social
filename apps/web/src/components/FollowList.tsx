"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { signTransaction } from "@stellar/freighter-api";
import { useWalletContext } from "./WalletProvider";
import { LinkoraClient, NETWORK_PASSPHRASES } from "linkora-sdk";
import { OptimisticStore } from "@/lib/optimisticStore";
import { AnimatedList } from "@/components/AnimatedList";

export interface FollowUser {
  address: string;
  username: string;
}

interface FollowListProps {
  address: string;
  type: "followers" | "following";
}

const networkPassphrase = process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE || NETWORK_PASSPHRASES.testnet;
const PAGE_SIZE = 50;

function getBlockieSvg(address: string) {
  let hash = 0;
  for (let i = 0; i < address.length; i++) {
    hash = address.charCodeAt(i) + ((hash << 5) - hash);
  }
  const c1 = (hash & 0x00ffffff).toString(16).padStart(6, "0");
  const c2 = ((hash >> 8) & 0x00ffffff).toString(16).padStart(6, "0");
  return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="40" height="40"><rect width="8" height="8" fill="%23${c1}"/><rect x="1" y="1" width="6" height="6" fill="%23${c2}" opacity="0.6"/><rect x="2" y="2" width="4" height="4" fill="%23${c1}" opacity="0.8"/></svg>`;
}

function formatAddress(addr: string) {
  if (addr.length < 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export function FollowList({ address, type }: FollowListProps) {
  return <FollowListPage key={`${address}:${type}`} address={address} type={type} />;
}

function FollowListPage({ address, type }: FollowListProps) {
  const [users, setUsers] = useState<FollowUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [blockedList, setBlockedList] = useState<string[]>([]);
  const { address: currentUser, network } = useWalletContext();
  const scope = JSON.stringify([network, currentUser]);
  const activeScope = useRef(scope);
  useEffect(() => {
    activeScope.current = scope;
    return () => {
      activeScope.current = "";
    };
  }, [scope]);

  const [, setTick] = useState(0);

  const request = useRef<AbortController | null>(null);
  const client = useRef<LinkoraClient | null>(null);

  useEffect(() => {
    client.current = new LinkoraClient({
      networkPassphrase,
      contractId:
        process.env.NEXT_PUBLIC_CONTRACT_ID ||
        "CBQHLSNMBF4HS3UX2PV72T75V2SXE7M2EZZTQ6YC5DSXIGGY4NPSAFAF",
      rpcUrl: process.env.NEXT_PUBLIC_SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org",
    });

    if (typeof window !== "undefined") {
      const storedBlocked = localStorage.getItem("linkora_blocked_accounts");
      if (storedBlocked) {
        try {
          setBlockedList(JSON.parse(storedBlocked));
        } catch {}
      }
    }

    const unsubscribe = OptimisticStore.subscribe(() => {
      setTick((t) => t + 1);
    });
    return unsubscribe;
  }, []);

  const load = useCallback(
    async (pageNumber: number) => {
      if (request.current) return;
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      setError(null);
      const offset = pageNumber * PAGE_SIZE;

      try {
        const res = await fetch(
          `/api/follows/${address}/${type}?limit=${PAGE_SIZE}&offset=${offset}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          throw new Error("Failed to load list");
        }
        const data = await res.json();
        if (controller.signal.aborted) return;
        const listField = type === "followers" ? data.followers : data.following;
        const nextUsers = Array.isArray(listField) ? listField : [];

        setUsers(nextUsers);
        setPage(pageNumber);
        setTotal(Number(data.total ?? offset + nextUsers.length));
        setHasMore(data.has_more ?? nextUsers.length >= PAGE_SIZE);
      } catch {
        if (controller.signal.aborted) return;
        setError("Failed to load users. Please try again later.");
        setHasMore(false);
      } finally {
        if (request.current === controller) {
          request.current = null;
          setLoading(false);
        }
      }
    },
    [address, type]
  );

  useEffect(() => {
    void load(0);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  const goToPreviousPage = useCallback(() => {
    if (!loading && page > 0) {
      load(page - 1);
    }
  }, [load, loading, page]);

  const goToNextPage = useCallback(() => {
    if (!loading && hasMore) {
      load(page + 1);
    }
  }, [hasMore, load, loading, page]);

  const handleToggleFollow = async (targetUser: FollowUser) => {
    if (!currentUser) {
      alert("Please connect your wallet to follow users.");
      return;
    }

    const targetAddress = targetUser.address;
    const key = `${scope}:${targetAddress}`;
    if (OptimisticStore.isPending(key)) return;
    const isFollowing = OptimisticStore.isFollowing(key);
    OptimisticStore.setPending(key, true);
    OptimisticStore.setFollowing(key, !isFollowing);

    try {
      if (targetAddress.includes("XXXX") || currentUser.includes("XXXX")) return;
      if (!client.current) throw new Error("Wallet client unavailable");
      const signer = {
        signTransaction: (xdr: string) => {
          if (activeScope.current !== scope) throw new Error("Wallet changed");
          return signTransaction(xdr, { address: currentUser, networkPassphrase });
        },
      };
      if (isFollowing) {
        await client.current.submitUnfollow(currentUser, targetAddress, signer);
      } else {
        await client.current.submitFollow(currentUser, targetAddress, signer);
      }
    } catch (err) {
      OptimisticStore.setFollowing(key, isFollowing);
      if (activeScope.current === scope)
        alert(err instanceof Error ? err.message : "Action failed");
    } finally {
      OptimisticStore.setPending(key, false);
    }
  };

  const visibleUsers = users.filter((u) => {
    const isBlocked = blockedList.includes(u.address);
    if (isBlocked) return false;

    if (searchQuery) {
      return u.username.toLowerCase().includes(searchQuery.toLowerCase());
    }
    return true;
  });
  const showPagination = total > PAGE_SIZE || page > 0 || hasMore;

  return (
    <div className="container mx-auto px-4 py-6 md:py-8 max-w-xl">
      <header className="flex flex-col gap-2 mb-6">
        <Link
          href={`/profile/${address}`}
          className="text-sm text-indigo-600 hover:text-indigo-800 font-semibold mb-2 inline-block self-start"
        >
          &larr; Back to Profile
        </Link>
        <h1 className="text-2xl font-bold text-gray-900">
          {type === "followers" ? "Followers" : "Following"}
        </h1>
      </header>

      <div className="mb-6">
        <input
          type="text"
          placeholder="Filter by username..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white text-gray-900 shadow-sm"
          aria-label="Filter users by username"
        />
      </div>

      {visibleUsers.length === 0 && !loading && (
        <div className="text-center p-8 bg-gray-50 border border-gray-200 rounded-2xl">
          <p className="text-gray-500">No accounts found.</p>
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <AnimatedList
        as="ul"
        role="list"
        aria-label={type === "followers" ? "Followers list" : "Following list"}
        items={visibleUsers}
        getKey={(user) => user.address}
        className="flex flex-col gap-3"
        renderItem={(user, state) => {
          const key = `${scope}:${user.address}`;
          const isFollowing = OptimisticStore.isFollowing(key);
          const isPending = OptimisticStore.isPending(key);
          const isMe = currentUser?.toLowerCase() === user.address.toLowerCase();

          return (
            <li
              key={user.address}
              role="listitem"
              tabIndex={0}
              className={`animated-list-item flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-all hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer ${
                state === "entering"
                  ? "animated-list-item--entering"
                  : state === "exiting"
                    ? "animated-list-item--exiting"
                    : ""
              }`}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                  window.location.href = `/profile/${user.address}`;
                }
              }}
            >
              <div className="flex w-full items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={getBlockieSvg(user.address)}
                  alt={`${user.username}'s avatar`}
                  className="h-10 w-10 flex-shrink-0 rounded-full border border-gray-200"
                />
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/profile/${user.address}`}
                    className="block truncate font-semibold text-gray-900 hover:text-indigo-600"
                  >
                    @{user.username}
                  </Link>
                  <span className="block truncate font-mono text-xs text-gray-500">
                    {formatAddress(user.address)}
                  </span>
                </div>

                {!isMe && currentUser && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isPending) handleToggleFollow(user);
                    }}
                    aria-disabled={isPending}
                    className={`flex h-[36px] flex-shrink-0 items-center justify-center rounded-lg px-4 py-1.5 text-sm font-semibold transition-all ${
                      isFollowing
                        ? "border border-gray-200 bg-gray-100 text-gray-700 hover:bg-gray-250"
                        : "bg-indigo-600 text-white hover:bg-indigo-700"
                    } ${isPending ? "cursor-not-allowed opacity-55" : "cursor-pointer"}`}
                    aria-label={
                      isPending
                        ? `Updating @${user.username}`
                        : isFollowing
                          ? `Following @${user.username}, activate to unfollow`
                          : `Follow @${user.username}`
                    }
                  >
                    {isPending ? "Updating..." : isFollowing ? "Following" : "Follow"}
                  </button>
                )}
              </div>
            </li>
          );
        }}
      />

      {loading && (
        <div className="flex items-center justify-center gap-2 p-6" aria-live="polite">
          <div className="w-5 h-5 border-2 border-gray-300 border-t-indigo-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Loading users...</p>
        </div>
      )}

      {showPagination && (
        <nav
          className="mt-6 flex items-center justify-between gap-3"
          aria-label={`${type === "followers" ? "Followers" : "Following"} pagination`}
        >
          <button
            type="button"
            onClick={goToPreviousPage}
            disabled={loading || page === 0}
            className="min-w-[88px] rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Prev
          </button>
          <span className="text-sm font-semibold text-gray-700" aria-live="polite">
            Page {page + 1}
          </span>
          <button
            type="button"
            onClick={goToNextPage}
            disabled={loading || !hasMore}
            className="min-w-[88px] rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
