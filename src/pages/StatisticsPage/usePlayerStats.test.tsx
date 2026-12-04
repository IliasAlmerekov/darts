// @vitest-environment jsdom
import type { getPlayerStats } from "@/shared/api/statistics";
import { renderHook, waitFor, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { queryClient } from "@/shared/query/queryClient";
import {
  INITIAL_PLAYER_STATS_PARAMS,
  statsQueries,
  type PlayerStatsParams,
} from "@/shared/query/statistics.queries";
import type { PlayerProps } from "@/types";
import * as statisticsApi from "@/shared/api/statistics";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { usePlayerStats } from "./usePlayerStats";

const responseForStats = vi.fn<typeof getPlayerStats>();
let getPlayerStatsMock: ReturnType<typeof vi.spyOn>;

const PLAYERS = [
  { id: 1, playerId: 1, name: "Alice", scoreAverage: 55.5, gamesPlayed: 10 },
  { id: 2, playerId: 2, name: "Bob", scoreAverage: 40.0, gamesPlayed: 5 },
];

function wrapper({ children }: { children: ReactNode }): React.JSX.Element {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe("usePlayerStats", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    responseForStats.mockReset();
    queryClient.clear();
    getPlayerStatsMock = vi.spyOn(statisticsApi, "getPlayerStats");
    const fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);

    for (const [limit, offset, sort] of [
      [10, 0, "name:asc"],
      [10, 10, "name:asc"],
      [10, 0, "average:desc"],
      [5, 15, "average:desc"],
    ] as const) {
      const params = new URLSearchParams({ limit: String(limit), offset: String(offset), sort });
      fetchStub.respond("GET", `/api/players/stats?${params}`, async () => {
        const signal = fetchStub.requests.at(-1)?.init?.signal ?? undefined;
        const data = await responseForStats(limit, offset, sort, signal);

        return createMockResponse({
          body: {
            limit,
            offset,
            items: data.items.map((item) => ({ ...item })),
            total: data.total,
          },
          headers: { "content-type": "application/json" },
        });
      });
    }
  });

  it("should start with loading true and no data", () => {
    responseForStats.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(
      () => usePlayerStats({ limit: 10, offset: 0, sortParam: "name:asc" }),
      { wrapper },
    );

    expect(result.current.loading).toBe(true);
    expect(result.current.stats).toEqual([]);
    expect(result.current.error).toBeNull();
  });

  it("reuses a prefetched first page instead of requesting it again", async () => {
    responseForStats.mockResolvedValue({ items: PLAYERS, total: 2 });
    await queryClient
      .query(statsQueries.players(INITIAL_PLAYER_STATS_PARAMS))
      .catch(() => undefined);
    expect(getPlayerStatsMock).toHaveBeenCalledTimes(1);

    const { result } = renderHook(() => usePlayerStats(INITIAL_PLAYER_STATS_PARAMS), { wrapper });

    expect(result.current.stats).toEqual(PLAYERS);
    expect(result.current.loading).toBe(false);
    expect(getPlayerStatsMock).toHaveBeenCalledTimes(1);
  });

  it("should expose fetched stats and total when API succeeds", async () => {
    responseForStats.mockResolvedValue({ items: PLAYERS, total: 2 });

    const { result } = renderHook(
      () => usePlayerStats({ limit: 10, offset: 0, sortParam: "name:asc" }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.stats).toHaveLength(2);
    expect(result.current.total).toBe(2);
    expect(result.current.error).toBeNull();
  });

  it("should handle paginated response with items array", async () => {
    responseForStats.mockResolvedValue({ items: PLAYERS, total: 42 });

    const { result } = renderHook(
      () => usePlayerStats({ limit: 10, offset: 0, sortParam: "name:asc" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.total).toBe(42);
    expect(result.current.stats.at(0)?.name).toBe("Alice");
  });

  it("should expose empty stats when API returns empty items array", async () => {
    responseForStats.mockResolvedValue({ items: [], total: 0 });

    const { result } = renderHook(
      () => usePlayerStats({ limit: 10, offset: 0, sortParam: "name:asc" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.total).toBe(0);
    expect(result.current.stats).toEqual([]);
  });

  it("should set error message and stop loading when API rejects", async () => {
    responseForStats.mockRejectedValue(new Error("Network error"));

    const { result } = renderHook(
      () => usePlayerStats({ limit: 10, offset: 0, sortParam: "name:asc" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe("Could not load player statistics");
    expect(result.current.stats).toEqual([]);
  });

  it("should re-fetch data and clear error when retry is called", async () => {
    responseForStats.mockRejectedValueOnce(new Error("fail"));
    responseForStats.mockResolvedValueOnce({ items: PLAYERS, total: 2 });

    const { result } = renderHook(
      () => usePlayerStats({ limit: 10, offset: 0, sortParam: "name:asc" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.error).toBe("Could not load player statistics"));

    act(() => {
      result.current.retry();
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBeNull();
    expect(result.current.stats).toHaveLength(2);
  });

  it("keeps previous data visible while retry is reloading the same query", async () => {
    let resolveRetry: ((value: { items: Array<PlayerProps>; total: number }) => void) | undefined;

    responseForStats.mockResolvedValueOnce({ items: PLAYERS, total: 20 });
    responseForStats.mockImplementationOnce(
      () =>
        new Promise<{ items: Array<PlayerProps>; total: number }>((resolve) => {
          resolveRetry = resolve;
        }),
    );

    const { result } = renderHook(
      () => usePlayerStats({ limit: 10, offset: 0, sortParam: "name:asc" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.retry();
    });

    await waitFor(() => expect(result.current.loading).toBe(true));
    expect(result.current.stats).toEqual(PLAYERS);
    expect(result.current.total).toBe(20);
    expect(result.current.error).toBeNull();

    act(() => {
      resolveRetry?.({
        items: [{ id: 3, playerId: 3, name: "Carol", scoreAverage: 62.1, gamesPlayed: 8 }],
        total: 20,
      });
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.stats).toEqual([
      { id: 3, playerId: 3, name: "Carol", scoreAverage: 62.1, gamesPlayed: 8 },
    ]);
    expect(getPlayerStatsMock).toHaveBeenCalledTimes(2);
  });

  it("should re-fetch when offset changes", async () => {
    responseForStats.mockResolvedValue({ items: PLAYERS, total: 2 });

    const { result, rerender } = renderHook(
      ({ offset }: { offset: number }) =>
        usePlayerStats({ limit: 10, offset, sortParam: "name:asc" }),
      { initialProps: { offset: 0 }, wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(getPlayerStatsMock).toHaveBeenCalledTimes(1);

    rerender({ offset: 10 });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(getPlayerStatsMock).toHaveBeenCalledTimes(2);
  });

  it("should re-fetch when sortParam changes", async () => {
    responseForStats.mockResolvedValue({ items: PLAYERS, total: 2 });

    const { result, rerender } = renderHook(
      ({ sortParam }: Pick<PlayerStatsParams, "sortParam">) =>
        usePlayerStats({ limit: 10, offset: 0, sortParam }),
      { initialProps: { sortParam: "name:asc" }, wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(getPlayerStatsMock).toHaveBeenCalledTimes(1);

    rerender({ sortParam: "average:desc" });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(getPlayerStatsMock).toHaveBeenCalledTimes(2);
  });

  it("keeps previous data while the next page is loading", async () => {
    let resolveNextPage:
      ((value: { items: Array<PlayerProps>; total: number }) => void) | undefined;

    responseForStats.mockResolvedValueOnce({ items: PLAYERS, total: 20 });
    responseForStats.mockImplementationOnce(
      () =>
        new Promise<{ items: Array<PlayerProps>; total: number }>((resolve) => {
          resolveNextPage = resolve;
        }),
    );

    const { result, rerender } = renderHook(
      ({ offset }: { offset: number }) =>
        usePlayerStats({ limit: 10, offset, sortParam: "name:asc" }),
      { initialProps: { offset: 0 }, wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender({ offset: 10 });

    expect(result.current.loading).toBe(true);
    expect(result.current.stats).toEqual(PLAYERS);
    expect(result.current.total).toBe(20);

    act(() => {
      resolveNextPage?.({
        items: [{ id: 3, playerId: 3, name: "Carol", scoreAverage: 62.1, gamesPlayed: 8 }],
        total: 20,
      });
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.stats).toEqual([
      { id: 3, playerId: 3, name: "Carol", scoreAverage: 62.1, gamesPlayed: 8 },
    ]);
  });

  it("serves a recently loaded page from cache when returning to it", async () => {
    responseForStats.mockResolvedValueOnce({ items: PLAYERS, total: 20 }).mockResolvedValueOnce({
      items: [{ id: 3, playerId: 3, name: "Carol", scoreAverage: 62.1, gamesPlayed: 8 }],
      total: 20,
    });

    const { result, rerender } = renderHook(
      ({ offset }: { offset: number }) =>
        usePlayerStats({ limit: 10, offset, sortParam: "name:asc" }),
      { initialProps: { offset: 0 }, wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender({ offset: 10 });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.stats.at(0)?.name).toBe("Carol");

    rerender({ offset: 0 });

    await waitFor(() => expect(result.current.stats).toEqual(PLAYERS));
    expect(result.current.loading).toBe(false);
    expect(getPlayerStatsMock).toHaveBeenCalledTimes(2);
  });

  it("ignores a late response for a previous page", async () => {
    let resolveFirstPage:
      ((value: { items: Array<PlayerProps>; total: number }) => void) | undefined;

    const carol = { id: 3, playerId: 3, name: "Carol", scoreAverage: 62.1, gamesPlayed: 8 };

    responseForStats
      .mockImplementationOnce(
        () =>
          new Promise<{ items: Array<PlayerProps>; total: number }>((resolve) => {
            resolveFirstPage = resolve;
          }),
      )
      .mockResolvedValueOnce({ items: [carol], total: 20 });

    const { result, rerender } = renderHook(
      ({ offset }: { offset: number }) =>
        usePlayerStats({ limit: 10, offset, sortParam: "name:asc" }),
      { initialProps: { offset: 0 }, wrapper },
    );

    rerender({ offset: 10 });
    await waitFor(() => expect(result.current.stats).toEqual([carol]));

    await act(async () => {
      resolveFirstPage?.({ items: PLAYERS, total: 20 });
      await Promise.resolve();
    });

    expect(result.current.stats).toEqual([carol]);
  });

  it("ignores a late response for a previous sort", async () => {
    let resolveFirstSort:
      ((value: { items: Array<PlayerProps>; total: number }) => void) | undefined;

    const carol = { id: 3, playerId: 3, name: "Carol", scoreAverage: 62.1, gamesPlayed: 8 };

    responseForStats
      .mockImplementationOnce(
        () =>
          new Promise<{ items: Array<PlayerProps>; total: number }>((resolve) => {
            resolveFirstSort = resolve;
          }),
      )
      .mockResolvedValueOnce({ items: [carol], total: 1 });

    const { result, rerender } = renderHook(
      ({ sortParam }: Pick<PlayerStatsParams, "sortParam">) =>
        usePlayerStats({ limit: 10, offset: 0, sortParam }),
      { initialProps: { sortParam: "name:asc" }, wrapper },
    );

    rerender({ sortParam: "average:desc" });
    await waitFor(() => expect(result.current.stats).toEqual([carol]));

    await act(async () => {
      resolveFirstSort?.({ items: PLAYERS, total: 2 });
      await Promise.resolve();
    });

    expect(result.current.stats).toEqual([carol]);
  });

  it("should pass limit, offset and sortParam to the API call", async () => {
    responseForStats.mockResolvedValue({ items: [], total: 0 });

    const { result } = renderHook(
      () => usePlayerStats({ limit: 5, offset: 15, sortParam: "average:desc" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(getPlayerStatsMock).toHaveBeenCalledWith(5, 15, "average:desc", expect.any(AbortSignal));
  });

  it("should not update state after unmount (no AbortController leak)", async () => {
    let resolve: (value: Awaited<ReturnType<typeof getPlayerStats>>) => void = () => {
      throw new Error("Attempted to resolve promise before it was initialized");
    };

    responseForStats.mockReturnValue(
      new Promise((res) => {
        resolve = res;
      }),
    );

    const { result, unmount } = renderHook(
      () => usePlayerStats({ limit: 10, offset: 0, sortParam: "name:asc" }),
      { wrapper },
    );

    expect(result.current.loading).toBe(true);
    unmount();

    // Resolve after unmount — should not cause React state update warning
    act(() => {
      resolve({ items: PLAYERS, total: 2 });
    });

    // State remains unchanged (hook unmounted)
    expect(result.current.loading).toBe(true);
  });
});
