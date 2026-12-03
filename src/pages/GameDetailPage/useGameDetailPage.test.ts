// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, useEffect, type ReactNode } from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from "react-router-dom";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FinishedPlayerResponse } from "@/shared/api/game";
import {
  buildExpectedPodiumPlaceholder,
  buildExpectedStandings,
  buildFinishedPlayerResponses,
} from "@/shared/types/game.test-support";
import { gameQueries } from "@/shared/query/game.queries";
import { createQueryClient } from "@/shared/query/queryClient";
import { useGameDetailPage } from "./useGameDetailPage";

let fetchStub: ReturnType<typeof createFetchStub>;

interface RouteParams {
  id?: string;
}

let routeParams: RouteParams = { id: "42" };
let testQueryClient: QueryClient;
let navigate: NavigateFunction;

function CaptureRoute({ children }: { children: ReactNode }): ReactNode {
  const currentNavigate = useNavigate();
  useEffect(() => {
    navigate = currentNavigate;
  }, [currentNavigate]);

  return children;
}

function buildFinishedPlayer(
  overrides: Partial<FinishedPlayerResponse> = {},
): FinishedPlayerResponse {
  return {
    playerId: 1,
    username: "Player",
    position: 1,
    placement: 1,
    roundsPlayed: 4,
    roundAverage: 50,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

function wrapper({ children }: { children: ReactNode }): ReactNode {
  return createElement(
    QueryClientProvider,
    { client: testQueryClient },
    createElement(
      MemoryRouter,
      { initialEntries: [`/details/${routeParams.id}`] },
      createElement(
        Routes,
        null,
        createElement(Route, {
          path: "/details/:id",
          element: createElement(CaptureRoute, null, children),
        }),
      ),
    ),
  );
}

function renderDetailHook() {
  return renderHook(() => useGameDetailPage(), { wrapper });
}

describe("useGameDetailPage", () => {
  beforeEach(() => {
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    routeParams = { id: "42" };
    testQueryClient = createQueryClient();
  });

  it("should build podium and leaderboard from the cached finished game", () => {
    testQueryClient.setQueryData(gameQueries.finished(42).queryKey, [
      buildFinishedPlayer({ playerId: 1, username: "Alice", position: 1, roundAverage: 75 }),
      buildFinishedPlayer({ playerId: 2, username: "Bob", position: 2, roundAverage: 65 }),
    ]);

    const { result } = renderDetailHook();

    expect(result.current.podiumData.map((entry) => entry.name)).toEqual(["Alice", "Bob", "-"]);
    expect(fetchStub.requests).toEqual([]);
  });

  it("should not read 1e3 as game 1000", () => {
    routeParams = { id: "1e3" };

    renderDetailHook();

    expect(fetchStub.requests).toEqual([]);
  });

  it("should show game B when game A's response arrives after B's", async () => {
    const gameA = deferred<Response>();
    const gameB = deferred<Response>();
    fetchStub.respond("GET", "/api/game/1/finished", () => gameA.promise);
    fetchStub.respond("GET", "/api/game/2/finished", () => gameB.promise);
    routeParams = { id: "1" };
    const { result } = renderDetailHook();

    await act(async () => {
      await navigate("/details/2");
    });
    await act(async () => {
      gameB.resolve(
        createMockResponse({
          headers: { "content-type": "application/json" },
          body: {
            gameId: 2,
            winnerRoundsPlayed: 4,
            winnerRoundAverage: 50,
            finishedPlayers: [{ ...buildFinishedPlayer({ playerId: 20, username: "Beta" }) }],
          },
        }),
      );
      await gameB.promise;
    });
    await act(async () => {
      gameA.resolve(
        createMockResponse({
          headers: { "content-type": "application/json" },
          body: {
            gameId: 1,
            winnerRoundsPlayed: 4,
            winnerRoundAverage: 50,
            finishedPlayers: [{ ...buildFinishedPlayer({ playerId: 10, username: "Alpha" }) }],
          },
        }),
      );
      await gameA.promise;
    });

    await waitFor(() => {
      expect(result.current.podiumData.map((entry) => entry.name)).toEqual(["Beta"]);
    });
  });

  describe("standings", () => {
    const [alice, bob, cara, dan] = buildExpectedStandings();
    const placeholder = buildExpectedPodiumPlaceholder();

    it.each([
      {
        playerCount: 2,
        podium: [alice, bob, placeholder],
        leaderboard: [],
      },
      {
        playerCount: 3,
        podium: [alice, bob, cara],
        leaderboard: [],
      },
      {
        playerCount: 4,
        podium: [alice, bob, cara],
        leaderboard: [dan],
      },
    ])(
      "should build podium and leaderboard when the game had $playerCount players",
      ({ playerCount, podium, leaderboard }) => {
        testQueryClient.setQueryData(
          gameQueries.finished(42).queryKey,
          buildFinishedPlayerResponses().slice(0, playerCount),
        );

        const { result } = renderDetailHook();

        expect(result.current.podiumData).toStrictEqual(podium);
        expect(result.current.leaderBoardList).toStrictEqual(leaderboard);
      },
    );
  });
});
