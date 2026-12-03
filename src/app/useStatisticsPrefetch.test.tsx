// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "@/shared/query/queryClient";
import { createFetchStub } from "@/test/fetchStub";
import { useStatisticsPrefetch } from "./useStatisticsPrefetch";

const IDLE_FALLBACK_DELAY_MS = 300;

function wrapper({ children }: { children: ReactNode }): React.JSX.Element {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe("useStatisticsPrefetch", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    queryClient.clear();
    fetchStub = createFetchStub();
    fetchStub.respond("GET", "/api/players/stats?limit=10&offset=0&sort=name%3Aasc", {
      body: { limit: 10, offset: 0, items: [], total: 0 },
    });
    vi.stubGlobal("fetch", fetchStub.fetch);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not load statistics while no user is signed in", async () => {
    renderHook(() => useStatisticsPrefetch(), { wrapper });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_DELAY_MS * 2);
    });

    expect(fetchStub.requests).toEqual([]);
  });

  it("loads the first statistics page once the auth query returns a user", async () => {
    renderHook(() => useStatisticsPrefetch(), { wrapper });

    act(() => {
      queryClient.setQueryData(["auth", "me"], { id: 1, roles: ["ROLE_ADMIN"] });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_DELAY_MS * 2);
    });

    expect(fetchStub.requests).toHaveLength(1);
    expect(fetchStub.requests).toContainEqual(
      expect.objectContaining({
        method: "GET",
        path: "/api/players/stats?limit=10&offset=0&sort=name%3Aasc",
        init: expect.objectContaining({ signal: expect.any(AbortSignal) }),
      }),
    );
  });

  it("does not load statistics for a signed-in user without the admin role", async () => {
    renderHook(() => useStatisticsPrefetch(), { wrapper });

    act(() => {
      queryClient.setQueryData(["auth", "me"], { id: 1, roles: ["ROLE_PLAYER"] });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_DELAY_MS * 2);
    });

    expect(fetchStub.requests).toEqual([]);
  });

  it("cancels the pending prefetch when the cache is cleared before it runs", async () => {
    renderHook(() => useStatisticsPrefetch(), { wrapper });

    act(() => {
      queryClient.setQueryData(["auth", "me"], { id: 1, roles: ["ROLE_ADMIN"] });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    act(() => {
      queryClient.clear();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_DELAY_MS * 2);
    });

    expect(fetchStub.requests).toEqual([]);
  });

  it("prefetches again for a user who signs in after a cache clear", async () => {
    renderHook(() => useStatisticsPrefetch(), { wrapper });

    act(() => {
      queryClient.setQueryData(["auth", "me"], { id: 1, roles: ["ROLE_ADMIN"] });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_DELAY_MS * 2);
    });
    expect(fetchStub.requests).toHaveLength(1);

    act(() => {
      queryClient.clear();
    });
    act(() => {
      queryClient.setQueryData(["auth", "me"], { id: 2, roles: ["ROLE_ADMIN"] });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_DELAY_MS * 2);
    });

    expect(fetchStub.requests).toHaveLength(2);
  });
});
