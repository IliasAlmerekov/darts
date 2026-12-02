// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildFinishedGame } from "@/shared/types/game.test-support";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import { createQueryClient } from "@/shared/query/queryClient";
import { statsQueries } from "@/shared/query/statistics.queries";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import * as statisticsApi from "@/shared/api/statistics";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { useGamesOverview } from "./useGamesOverview";

const ALICE_GAME = buildFinishedGame({
  id: 1,
  winnerRounds: 12,
  winnerName: "Alice",
  playersCount: 4,
  date: "2024-01-15T00:00:00Z",
});

const BOB_GAME = buildFinishedGame({
  id: 2,
  winnerRounds: 8,
  winnerName: "Bob",
  playersCount: 3,
  date: "2024-01-10T00:00:00Z",
});

const GAMES = [ALICE_GAME, BOB_GAME];

const INCOMPLETE_GAME = { id: 3, winnerRounds: 12, winnerName: null, playersCount: 4, date: null };

let testQueryClient: QueryClient;
let router: ReturnType<typeof createMemoryRouter>;
let fetchStub: ReturnType<typeof createFetchStub>;
let getGamesOverviewMock: ReturnType<typeof vi.spyOn>;
let logError: ReturnType<typeof vi.spyOn>;
let holdNavigation: boolean;

function wrapper({ children }: { children: ReactNode }): ReactNode {
  router = createMemoryRouter(
    [
      {
        id: "test",
        path: "/games",
        element: children,
        loader: ({ request }) =>
          holdNavigation && new URL(request.url).search ? new Promise(() => {}) : null,
      },
    ],
    { initialEntries: ["/games"], hydrationData: { loaderData: { test: null } } },
  );

  return createElement(
    QueryClientProvider,
    { client: testQueryClient },
    createElement(RouterProvider, { router }),
  );
}

function renderOverviewHook() {
  return renderHook(() => useGamesOverview(), { wrapper });
}

function deferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

// ── useGamesOverview hook tests ───────────────────────────────────────────────
describe("useGamesOverview", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    getGamesOverviewMock = vi.spyOn(statisticsApi, "getGamesOverview");
    logError = vi.spyOn(clientLogger, "error").mockImplementation(() => {});
    holdNavigation = false;
    testQueryClient = createQueryClient();
  });

  it("should return the games the loader cached without a second request", () => {
    testQueryClient.setQueryData(statsQueries.games({ limit: 9, offset: 0 }).queryKey, {
      items: GAMES,
      total: 2,
    });

    const { result } = renderOverviewHook();

    expect(result.current.games).toHaveLength(2);
    expect(result.current.total).toBe(2);
    expect(result.current.error).toBeNull();
    expect(getGamesOverviewMock).not.toHaveBeenCalled();
  });

  it("should return loading=true when navigation state is loading", async () => {
    testQueryClient.setQueryData(statsQueries.games({ limit: 9, offset: 0 }).queryKey, {
      items: GAMES,
      total: 2,
    });

    const { result } = renderOverviewHook();
    holdNavigation = true;
    act(() => {
      void router.navigate("/games?offset=9");
    });
    await waitFor(() => expect(result.current.loading).toBe(true));
  });

  it("should show the games overview error message when the read fails", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", () =>
      Promise.reject(new Error("Network error")),
    );

    const { result } = renderOverviewHook();

    await waitFor(() => {
      expect(result.current.error).toBe("Could not load games overview");
    });
    expect(result.current.games).toEqual([]);
    expect(result.current.total).toBe(0);
  });

  it("should put the query in an error state and log when a row is incomplete", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: [{ ...ALICE_GAME }, INCOMPLETE_GAME], total: 2 },
    });

    const { result } = renderOverviewHook();

    await waitFor(() => {
      expect(result.current.error).toBe("Could not load games overview");
    });
    expect(result.current.games).toEqual([]);
    expect(
      testQueryClient.getQueryState(statsQueries.games({ limit: 9, offset: 0 }).queryKey)?.status,
    ).toBe("error");
    expect(logError).toHaveBeenCalledWith("statistics.games-overview.invalid-data", {
      context: { limit: 9, offset: 0, invalidGameIds: [3] },
    });
    expect(logError).not.toHaveBeenCalledWith(
      "statistics.games-overview.fetch.failed",
      expect.anything(),
    );
  });

  it("should refetch the query on retry and show the new games", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", () =>
      Promise.reject(new Error("Network error")),
    );
    const { result } = renderOverviewHook();
    await waitFor(() => {
      expect(result.current.error).not.toBeNull();
    });

    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: GAMES.map((game) => ({ ...game })), total: 2 },
    });
    act(() => {
      result.current.retry();
    });

    await waitFor(() => {
      expect(result.current.games).toHaveLength(2);
    });
    expect(result.current.error).toBeNull();
    expect(getGamesOverviewMock).toHaveBeenCalledTimes(2);
  });

  it("should show offset B's games when offset A's response arrives after B's", async () => {
    const pageA = deferred<Response>();
    const pageB = deferred<Response>();
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", () => pageA.promise);
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=9", () => pageB.promise);
    const { result } = renderOverviewHook();

    await act(async () => {
      await router.navigate("/games?offset=9");
    });
    await act(async () => {
      pageB.resolve(
        createMockResponse({
          body: { limit: 9, offset: 9, items: [{ ...BOB_GAME }], total: 11 },
          headers: { "content-type": "application/json" },
        }),
      );
      await pageB.promise;
    });
    await act(async () => {
      pageA.resolve(
        createMockResponse({
          body: { limit: 9, offset: 0, items: [{ ...ALICE_GAME }], total: 11 },
          headers: { "content-type": "application/json" },
        }),
      );
      await pageA.promise;
    });

    await waitFor(() => {
      expect(result.current.games.map((game) => game.winnerName)).toEqual(["Bob"]);
    });
  });
});
