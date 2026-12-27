import { renderHook, act } from "@testing-library/react";
import { useNotifications } from "../useNotifications";
import { NotificationsProvider, useNotificationsContext } from "@/contexts/NotificationsContext";

let mockAddress: string | null = "GA";
jest.mock("@/components/WalletProvider", () => ({
  useWalletContext: () => ({ address: mockAddress }),
}));

const originalSocket = globalThis.WebSocket;
class FakeWebSocket {
  onopen: (() => void) | null = null;
  onmessage: ((ev: unknown) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  send = jest.fn();
  close = jest.fn();
}

const key = "linkora:notifications:items:GA";
const item = {
  id: "n1",
  type: "follow",
  actor: "GB",
  timestamp: new Date().toISOString(),
  read: false,
};

beforeEach(() => {
  globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
  mockAddress = "GA";
  localStorage.clear();
  localStorage.setItem(key, JSON.stringify([item]));
});

afterEach(() => {
  globalThis.WebSocket = originalSocket;
  localStorage.clear();
});

function renderInbox() {
  return renderHook(
    () => ({
      ...useNotifications(),
      badge: useNotificationsContext().unreadCount,
    }),
    { wrapper: NotificationsProvider }
  );
}

it("preserves unread items on mount and applies a single read only once", () => {
  const { result } = renderInbox();
  expect(result.current.badge).toBe(1);
  expect(result.current.notifications[0].read).toBe(false);
  act(() => {
    result.current.markRead("n1");
    result.current.markRead("n1");
  });
  expect(result.current.notifications[0].read).toBe(true);
  expect(result.current.badge).toBe(0);
  expect(JSON.parse(localStorage.getItem(key)!)[0].read).toBe(true);
});

it("updates the other tab and reconciles missed changes on reconnect", () => {
  const first = renderInbox();
  const second = renderInbox();
  act(() => first.result.current.markRead("n1"));
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  expect(second.result.current.badge).toBe(0);
  expect(second.result.current.notifications[0].read).toBe(true);
  localStorage.setItem(key, JSON.stringify([{ ...item, id: "n2" }]));
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  expect(second.result.current.badge).toBe(1);
});

it("ignores the previous wallet's unread state after switching", () => {
  const { rerender, result } = renderInbox();
  mockAddress = "GC";
  rerender();
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  expect(result.current.notifications).toEqual([]);
  expect(result.current.badge).toBe(0);
});
