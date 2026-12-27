"use client";

import { useCallback, useEffect, useState } from "react";
import { useNotificationsContext } from "@/contexts/NotificationsContext";

const DEFAULT_POLL_INTERVAL_MS = 30_000;

export interface UseNotificationBadgeOptions {
  pollIntervalMs?: number;
  /** Override the persisted-count refresh for hosts with a remote badge API. */
  fetchUnreadCount?: () => Promise<number>;
}

/** Keeps the navbar badge in sync with unread notifications persisted by the app. */
export function useNotificationBadge({
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  fetchUnreadCount,
}: UseNotificationBadgeOptions = {}) {
  const { markAllRead, resetUnread, unreadCount: localCount } = useNotificationsContext();
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!fetchUnreadCount) return;
    setIsLoading(true);
    try {
      const count = await fetchUnreadCount();
      setUnreadCount(Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0);
    } catch {
      // Keep the last known badge value when a refresh fails.
    } finally {
      setIsLoading(false);
    }
  }, [fetchUnreadCount]);

  useEffect(() => {
    if (!fetchUnreadCount) return;
    void refresh();
    if (pollIntervalMs <= 0) return;
    const timer = window.setInterval(() => void refresh(), pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [fetchUnreadCount, pollIntervalMs, refresh]);

  const markAllNotificationsRead = useCallback(() => {
    markAllRead();
    resetUnread();
    setUnreadCount(0);
  }, [markAllRead, resetUnread]);

  return {
    unreadCount: fetchUnreadCount ? unreadCount : localCount,
    isLoading,
    markAllRead: markAllNotificationsRead,
    refresh,
  };
}
