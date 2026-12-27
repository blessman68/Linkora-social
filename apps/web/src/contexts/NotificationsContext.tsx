"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useWalletContext } from "@/components/WalletProvider";
import { useConfetti } from "@/hooks/useConfetti";

const LS_UNREAD_KEY = "linkora:notifications:unread";
const LS_NOTIFICATIONS_KEY = "linkora:notifications:items";
const PAGE_SIZE = 10;
const EXCERPT_LEN = 60;
const INDEXER_URL = process.env.NEXT_PUBLIC_INDEXER_URL ?? "http://localhost:3001";
const INDEXER_WS_URL = INDEXER_URL.replace(/^http/, "ws") + "/ws";

export type NotificationType = "follow" | "like" | "tip" | "mention" | "governance";

export interface Notification {
  id: string;
  type: NotificationType;
  actor: string;
  postId?: number;
  proposalId?: number;
  parameter?: string;
  amountXlm?: string;
  excerpt?: string;
  timestamp: string;
  read: boolean;
}

export interface ActionNotification {
  id: string;
  status: "pending" | "success" | "error";
  message: string;
  txHash?: string;
  createdAt: number;
}

export type NewActionNotification = Omit<ActionNotification, "id" | "createdAt">;
export type ActionNotificationPatch = Partial<Omit<ActionNotification, "id" | "createdAt">>;

interface NotificationsContextValue {
  // Global unread badge (persisted across sessions)
  unreadCount: number;
  incrementUnread: () => void;
  decrementUnread: () => void;
  resetUnread: () => void;

  // Derived count of unread inbox notifications
  inboxUnreadCount: number;

  // Action notifications — stored keyed by id so they are retrievable/updatable
  actionNotifications: ActionNotification[];
  addNotification: (notification: NewActionNotification) => string;
  updateNotification: (id: string, notification: ActionNotificationPatch) => void;
  getNotification: (id: string) => ActionNotification | undefined;

  // Inbox notifications — the persistent, indexer-driven feed
  notifications: Notification[];
  hasMore: boolean;
  markRead: (id: string) => void;
  addInboxNotification: (item: Notification) => void;
  markAllRead: () => void;
  loadMore: () => void;
}

const NotificationsContext = createContext<NotificationsContextValue>({
  unreadCount: 0,
  incrementUnread: () => {},
  decrementUnread: () => {},
  resetUnread: () => {},
  inboxUnreadCount: 0,
  actionNotifications: [],
  addNotification: () => "",
  updateNotification: () => {},
  getNotification: () => undefined,
  notifications: [],
  hasMore: false,
  markRead: () => {},
  addInboxNotification: () => {},
  markAllRead: () => {},
  loadMore: () => {},
});

export function useNotificationsContext(): NotificationsContextValue {
  return useContext(NotificationsContext);
}

export function useNotification(): NotificationsContextValue {
  return useNotificationsContext();
}

function loadStored(address: string): Notification[] {
  try {
    const raw = localStorage.getItem(`${LS_NOTIFICATIONS_KEY}:${address}`);
    if (!raw) return [];
    const items = JSON.parse(raw);
    return Array.isArray(items) ? items.filter((item) => typeof item?.id === "string") : [];
  } catch {
    return [];
  }
}

function persist(address: string, items: Notification[]): void {
  localStorage.setItem(`${LS_NOTIFICATIONS_KEY}:${address}`, JSON.stringify(items));
}

function stroopsToXlm(amount: bigint | string | number): string {
  return (Number(amount) / 1e7).toFixed(2);
}

async function fetchPostExcerpt(postId: number): Promise<string | undefined> {
  try {
    const res = await fetch(`${INDEXER_URL}/api/posts/${postId}`);
    if (!res.ok) return undefined;
    const post = (await res.json()) as { content?: string };
    if (!post.content) return undefined;
    const text = post.content.trim();
    return text.length > EXCERPT_LEN ? `${text.slice(0, EXCERPT_LEN)}…` : text;
  } catch {
    return undefined;
  }
}

function sortByTimestampDesc(items: Notification[]): Notification[] {
  return [...items].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { address } = useWalletContext();

  // The inbox count is derived from read flags. Persist only additional action badges.
  const badgeKey = address ? `${LS_UNREAD_KEY}:${address}` : null;
  const [actionCount, setActionCount] = useState(0);
  const [owner, setOwner] = useState(address);

  // Action notifications keyed by id (from addNotification/updateNotification)
  const [actionNotifications, setActionNotifications] = useState<
    Record<string, ActionNotification>
  >({});

  // Persistent inbox notifications (from indexer WS), owned by this provider
  const [inboxNotifications, setInboxNotifications] = useState<Notification[]>([]);
  const [page, setPage] = useState(1);

  const addressRef = useRef<string | null>(null);
  const idRef = useRef(0);

  // Confetti — fires once per session on the very first tip received
  const { fireConfetti } = useConfetti();

  const reconcile = useCallback(() => {
    setOwner(address);
    setInboxNotifications(address ? loadStored(address) : []);
    setActionCount(badgeKey ? Number(localStorage.getItem(badgeKey)) || 0 : 0);
  }, [address, badgeKey]);

  useEffect(() => {
    addressRef.current = address;
    setActionNotifications({});
    setPage(1);
    reconcile();
    const sync = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === badgeKey ||
        event.key === `${LS_NOTIFICATIONS_KEY}:${address}`
      )
        reconcile();
    };
    window.addEventListener("storage", sync);
    window.addEventListener("online", reconcile);
    window.addEventListener("pageshow", reconcile);
    return () => {
      addressRef.current = null;
      window.removeEventListener("storage", sync);
      window.removeEventListener("online", reconcile);
      window.removeEventListener("pageshow", reconcile);
    };
  }, [address, badgeKey, reconcile]);

  const changeCount = useCallback(
    (delta: number) => {
      if (addressRef.current !== address) return;
      if (!badgeKey) {
        setActionCount((count) => (delta ? Math.max(0, count + delta) : 0));
        return;
      }
      const count = Number(localStorage.getItem(badgeKey)) || 0;
      const next = delta ? Math.max(0, count + delta) : 0;
      localStorage.setItem(badgeKey, String(next));
      setActionCount(next);
    },
    [address, badgeKey]
  );
  const incrementUnread = useCallback(() => changeCount(1), [changeCount]);
  const decrementUnread = useCallback(() => changeCount(-1), [changeCount]);
  const resetUnread = useCallback(() => changeCount(0), [changeCount]);

  const addNotification = useCallback(
    (notification: NewActionNotification) => {
      const id = `notification-${Date.now()}-${idRef.current++}`;
      setActionNotifications((prev) => ({
        ...prev,
        [id]: { ...notification, id, createdAt: Date.now() },
      }));
      if (notification.status !== "pending") incrementUnread();
      return id;
    },
    [incrementUnread]
  );

  const updateNotification = useCallback(
    (id: string, notification: ActionNotificationPatch) => {
      setActionNotifications((prev) => {
        if (!prev[id]) return prev;
        return { ...prev, [id]: { ...prev[id], ...notification } };
      });
      if (notification.status && notification.status !== "pending") incrementUnread();
    },
    [incrementUnread]
  );

  const getNotification = useCallback(
    (id: string): ActionNotification | undefined => {
      return actionNotifications[id];
    },
    [actionNotifications]
  );

  // ---- Inbox notifications (persistent, indexer-driven) ----

  // Serialize read-modify-write operations across tabs where Web Locks is available.
  const updateInbox = useCallback(
    (update: (items: Notification[]) => Notification[]) => {
      if (!address) return;
      const commit = () => {
        if (addressRef.current !== address) return;
        const stored = loadStored(address);
        const next = update(stored);
        if (next !== stored) persist(address, next);
        setInboxNotifications(next);
      };
      if (navigator.locks)
        void navigator.locks.request(`${LS_NOTIFICATIONS_KEY}:${address}`, commit);
      else commit();
    },
    [address]
  );

  const addInboxNotification = useCallback(
    (n: Notification) => {
      updateInbox((items) => {
        if (items.some((item) => item.id === n.id)) return items;
        if (n.type === "tip") void fireConfetti();
        return sortByTimestampDesc([n, ...items]);
      });
    },
    [updateInbox, fireConfetti]
  );

  useEffect(() => {
    if (!address) return;
    let disposed = false;
    let retry: number | undefined;
    let ws: WebSocket;
    const connect = () => {
      ws = new WebSocket(INDEXER_WS_URL);
      ws.onclose = () => {
        if (!disposed) retry = window.setTimeout(connect, 3000);
      };
      ws.onopen = () => {
        if (disposed) return;
        reconcile();
        ws.send(
          JSON.stringify({
            action: "subscribe",
            types: ["follow", "like", "tip", "gov_proposal_created", "gov_proposal_executed"],
          })
        );
      };

      ws.onmessage = async (e) => {
        try {
          const { type, payload } = JSON.parse(e.data);
          if (!payload || !payload.data) return;

          const data = payload.data;
          const timestamp = data.ledgerClosedAt ?? new Date().toISOString();
          const eventId = String(data.pagingToken ?? `${type}-${JSON.stringify(data)}`);

          if (type === "follow" && data.followee === address) {
            addInboxNotification({
              id: eventId,
              type: "follow",
              actor: data.follower,
              timestamp,
              read: false,
            });
          } else if (type === "like" && data.user !== address) {
            const excerpt = await fetchPostExcerpt(data.post_id);
            addInboxNotification({
              id: eventId,
              type: "like",
              actor: data.user,
              postId: data.post_id,
              excerpt,
              timestamp,
              read: false,
            });
          } else if (type === "tip" && data.tipper !== address) {
            const excerpt = await fetchPostExcerpt(data.post_id);
            addInboxNotification({
              id: eventId,
              type: "tip",
              actor: data.tipper,
              postId: data.post_id,
              amountXlm: stroopsToXlm(data.amount),
              excerpt,
              timestamp,
              read: false,
            });
          } else if (type === "gov_proposal_created") {
            addInboxNotification({
              id: eventId,
              type: "governance",
              actor: data.proposer ?? "System",
              proposalId: data.proposal_id,
              parameter: data.parameter,
              excerpt: "A new governance proposal was created",
              timestamp,
              read: false,
            });
          } else if (type === "gov_proposal_executed") {
            addInboxNotification({
              id: eventId,
              type: "governance",
              actor: "System",
              proposalId: data.proposal_id,
              parameter: data.parameter,
              excerpt: "A governance proposal was executed",
              timestamp,
              read: false,
            });
          }
        } catch (err) {
          console.error("Failed to process websocket message", err);
        }
      };
    };
    connect();
    return () => {
      disposed = true;
      window.clearTimeout(retry);
      ws.close();
    };
  }, [address, addInboxNotification, reconcile]);

  const markRead = useCallback(
    (id: string) => {
      updateInbox((items) =>
        items.map((item) => (item.id === id ? { ...item, read: true } : item))
      );
    },
    [updateInbox]
  );

  const markAllRead = useCallback(() => {
    updateInbox((items) => items.map((item) => ({ ...item, read: true })));
    resetUnread();
  }, [resetUnread, updateInbox]);

  const loadMore = useCallback(() => {
    setPage((p) => p + 1);
  }, []);

  const inbox = owner === address ? inboxNotifications : [];
  const visibleNotifications = inbox.slice(0, page * PAGE_SIZE);
  const hasMore = inbox.length > page * PAGE_SIZE;
  const inboxUnreadCount = inbox.filter((n) => !n.read).length;
  const unreadCount = owner === address ? inboxUnreadCount + actionCount : 0;
  const actionNotificationsList = useMemo(
    () => Object.values(actionNotifications),
    [actionNotifications]
  );

  const value = useMemo(
    () => ({
      unreadCount,
      incrementUnread,
      decrementUnread,
      resetUnread,
      inboxUnreadCount,
      actionNotifications: actionNotificationsList,
      addNotification,
      updateNotification,
      getNotification,
      notifications: visibleNotifications,
      hasMore,
      markRead,
      addInboxNotification,
      markAllRead,
      loadMore,
    }),
    [
      unreadCount,
      incrementUnread,
      decrementUnread,
      resetUnread,
      inboxUnreadCount,
      actionNotificationsList,
      addNotification,
      updateNotification,
      getNotification,
      visibleNotifications,
      hasMore,
      markRead,
      addInboxNotification,
      markAllRead,
      loadMore,
    ]
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}
