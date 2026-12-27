/**
 * page.quota.test.tsx
 *
 * Regression test for storage-quota exhaustion while browsing the feed.
 *
 * The feed page persists every fetched page of posts through
 * useFeedPersistence. When localStorage rejects writes with a quota error,
 * the rendered feed must keep working from component state (in memory) and
 * unrelated storage keys must never be cleared by eviction attempts.
 *
 * Asynchronous dependencies (fetch, WebSocket) are replaced with controlled
 * fixtures so the scenario runs deterministically.
 */

import React from "react";
import { act, render, screen } from "@testing-library/react";
import FeedPage from "./page";

const mockUseWallet = jest.fn();
const mockUseMobileDetect = jest.fn();

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

jest.mock("@/hooks/useWallet", () => ({
  useWallet: () => mockUseWallet(),
}));

// The real persistence hook is intentionally NOT mocked here: its storage
// write path is what must survive the emulated quota error.
jest.mock("@/hooks/useMobileDetect", () => ({
  useMobileDetect: () => mockUseMobileDetect(),
}));

jest.mock("@/components/AppSidebar", () => ({
  AppSidebar: () => <div>AppSidebar</div>,
}));

jest.mock("@/components/onboarding/OnboardingGuard", () => ({
  OnboardingGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock("@/components/AnimatedList", () => ({
  AnimatedList: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock("@/components/FeedSkeleton", () => ({
  FeedSkeleton: () => <div>Loading feed</div>,
}));

jest.mock("@/components/PostCard", () => ({
  PostCard: ({ post }: { post: { id: string | number; content?: string } }) => (
    <div>{post.content ?? `Post ${post.id}`}</div>
  ),
  PostCardSkeleton: () => <div>Loading post</div>,
}));

jest.mock("@/components/cards/MasonryCard", () => ({
  MasonryCard: ({ post }: { post: { id: string | number; content?: string } }) => (
    <div>{post.content ?? `Masonry ${post.id}`}</div>
  ),
}));

jest.mock("@/components/mobile/MobileHeader", () => ({
  MobileHeader: () => <div>MobileHeader</div>,
}));

jest.mock("@/components/mobile/MobileFeed", () => ({
  MobileFeed: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock("@/components/forms/FieldError", () => ({
  FieldError: () => null,
}));

jest.mock("@/lib/optimisticStore", () => ({
  OptimisticStore: {
    setLikeState: jest.fn(),
    setTipState: jest.fn(),
    reconcileFeed: jest.fn(),
  },
  useOptimisticLike: () => ({ isLiked: false, likeCount: 0 }),
  useOptimisticTip: () => ({ tipTotal: 0 }),
}));

jest.mock("@/lib/tx", () => ({
  buildSignAndSubmit: jest.fn(),
}));

jest.mock("../../../../../packages/sdk/src/client", () => ({
  LinkoraClient: jest.fn(),
}));

class MockWebSocket {
  public onopen: ((event?: Event) => void) | null = null;
  public onmessage: ((event: MessageEvent) => void) | null = null;
  public onerror: (() => void) | null = null;
  public onclose: (() => void) | null = null;
  public send = jest.fn();
  public close = jest.fn();
  constructor(_url: string) {}
}

describe("FeedPage under storage quota exhaustion", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUseWallet.mockReturnValue({
      address: null,
      connected: false,
      connect: jest.fn(),
    });
    mockUseMobileDetect.mockReturnValue(false);

    (global as typeof globalThis & { WebSocket?: typeof MockWebSocket }).WebSocket =
      MockWebSocket as any;

    // Controlled fetch fixture: a deterministic page of explore posts.
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        posts: [
          {
            id: 1,
            author: "GA",
            content: "Quota-safe post one",
            created_at: "2024-01-02T00:00:00Z",
          },
          {
            id: 2,
            author: "GB",
            content: "Quota-safe post two",
            created_at: "2024-01-01T00:00:00Z",
          },
        ],
        has_more: false,
      }),
    }) as unknown as typeof fetch;

    // localStorage emulation: reads and removals work, writes always exhaust
    // the quota — the condition the regression must survive.
    const store = new Map<string, string>([["wallet_session", "abc123"]]);
    Object.defineProperty(window, "localStorage", {
      writable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, _value: string) => {
          throw new Error("QuotaExceededError: The quota has been exceeded");
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });
    Object.defineProperty(window, "scrollY", { value: 0, writable: true });
    window.scrollTo = jest.fn();
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
    jest.restoreAllMocks();
    delete (global as { WebSocket?: unknown }).WebSocket;
  });

  it("keeps rendering the active feed from memory when snapshot writes hit the quota", async () => {
    let unmount: (() => void) | undefined;

    await act(async () => {
      unmount = render(<FeedPage />).unmount;
    });

    // The fetched page of posts is readable from component state even though
    // every persistence write fails.
    expect(screen.getByText("Quota-safe post one")).toBeInTheDocument();
    expect(screen.getByText("Quota-safe post two")).toBeInTheDocument();

    // Flush the debounced persistence effect while the quota error is active.
    await act(async () => {
      jest.advanceTimersByTime(400);
    });

    expect(screen.getByText("Quota-safe post one")).toBeInTheDocument();

    // Persistence attempted the feed snapshot write and dropped it gracefully.
    expect(window.localStorage.getItem("linkora_feed_explore")).toBeNull();
    // Unrelated storage keys are untouched by quota-driven eviction.
    expect(window.localStorage.getItem("wallet_session")).toBe("abc123");

    unmount?.();
  });
});
