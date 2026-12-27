"use client";

import { useNotificationsContext } from "@/contexts/NotificationsContext";

export type { NotificationType, Notification } from "@/contexts/NotificationsContext";

export function useNotifications() {
  const {
    notifications,
    hasMore,
    inboxUnreadCount,
    markAllRead,
    markRead,
    loadMore,
    addInboxNotification,
  } = useNotificationsContext();
  return {
    notifications,
    hasMore,
    unreadCount: inboxUnreadCount,
    markAllRead,
    markRead,
    loadMore,
    addNotification: addInboxNotification,
  };
}
