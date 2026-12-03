// @vitest-environment jsdom

import React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameSummaryResponse, ThrowAckResponse, GameThrowsResponse } from "@/shared/api/game";
import { gameQueries } from "@/shared/query/game.queries";
import { createQueryClient } from "@/shared/query/queryClient";
import { QueryClientWrapper } from "@/test/QueryClientWrapper";
import { $gameData, resetGameStore, acceptGame } from "@/shared/store";
import { buildBackendPlayer, buildGameThrowsResponse } from "@/shared/types/game.test-support";
import * as gameApi from "@/shared/api/game";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { useGameSession } from "./useGameSession";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return { promise, resolve };
}

function buildGame(id: number, aliceScore = 301): GameThrowsResponse {
  return buildGameThrowsResponse({
    id,
    settings: { startScore: 301, doubleOut: false, tripleOut: false },
    players: [
      buildBackendPlayer({ id: 1, name: "Alice", score: aliceScore, isActive: true }),
      buildBackendPlayer({ id: 2, name: "Bob", score: 301 }),
    ],
  });
}

function buildThrowAck(gameId: number): ThrowAckResponse {
  return {
    type: "ack",
    success: true,
    gameId,
    stateVersion: "v2",
    throw: null,
    scoreboardDelta: {
      changedPlayers: [
        { playerId: 1, name: "Alice", score: 281, isActive: true, isGuest: false, isBust: null },
        { playerId: 2, name: "Bob", score: 301, isActive: false, isGuest: false, isBust: null },
      ],
      winnerId: null,
      status: "started",
      currentRound: 1,
    },
    serverTs: "2026-10-23T10:00:00Z",
  };
}

async function flushResponses(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

describe("useGameSession", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    resetGameStore();
  });

  describe("finish game from the overlay", () => {
    const summary: GameSummaryResponse = [
      {
        playerId: 1,
        username: "Alice",
        position: 1,
        placement: 1,
        roundsPlayed: 3,
        roundAverage: 100,
      },
      { playerId: 2, username: "Bob", position: 2, placement: 2, roundsPlayed: 3, roundAverage: 0 },
      {
        playerId: 3,
        username: "Cara",
        position: 3,
        placement: 3,
        roundsPlayed: 3,
        roundAverage: 0,
      },
    ];

    function buildCheckoutAck(): ThrowAckResponse {
      return {
        ...buildThrowAck(1),
        scoreboardDelta: {
          changedPlayers: [
            { playerId: 1, name: "Alice", score: 0, isActive: false, isGuest: false, isBust: null },
            { playerId: 2, name: "Bob", score: 301, isActive: true, isGuest: false, isBust: null },
          ],
          winnerId: 1,
          status: "started",
          currentRound: 1,
        },
      };
    }

    function buildCheckoutGame(): GameThrowsResponse {
      const game = buildGame(1, 20);
      game.players.push(buildBackendPlayer({ id: 3, name: "Cara", score: 301 }));

      return game;
    }

    async function renderCheckedOutGame(client = createQueryClient()) {
      fetchStub.respond("GET", "/api/game/1", { body: buildCheckoutGame() });
      const ack = createDeferred<Response>();
      fetchStub.respond("POST", "/api/game/1/throw/delta", () => ack.promise);

      const rendered = renderHook(() => useGameSession(1), {
        wrapper: ({ children }) => React.createElement(QueryClientProvider, { client }, children),
      });

      await waitFor(() => expect(rendered.result.current.view.canThrow).toBe(true));
      act(() => rendered.result.current.commands.throwDart(20));

      return { ...rendered, ack };
    }

    it("waits for the checkout ack, finishes once and seeds the summary", async () => {
      const finishGameMock = vi.spyOn(gameApi, "finishGame");
      const client = createQueryClient();
      const { result, ack } = await renderCheckedOutGame(client);
      expect(result.current.view).toMatchObject({
        shouldShowFinishOverlay: true,
        canFinishGame: false,
      });
      act(() => result.current.commands.finishGame());
      expect(finishGameMock).not.toHaveBeenCalled();

      ack.resolve(
        createMockResponse({
          body: buildCheckoutAck(),
          headers: { "content-type": "application/json" },
        }),
      );
      await waitFor(() => expect(result.current.view.canFinishGame).toBe(true));
      const finished = createDeferred<Response>();
      fetchStub.respond("POST", "/api/game/1/finish", () => finished.promise);
      act(() => {
        result.current.commands.finishGame();
        result.current.commands.finishGame();
      });

      expect(finishGameMock).toHaveBeenCalledTimes(1);
      expect(finishGameMock).toHaveBeenCalledWith(1, expect.any(AbortSignal));
      expect(result.current.view.isFinishPending).toBe(true);
      finished.resolve(
        createMockResponse({
          body: {
            gameId: 1,
            winnerRoundsPlayed: 3,
            winnerRoundAverage: 100,
            finishedPlayers: summary.map((player) => ({ ...player })),
          },
          headers: { "content-type": "application/json" },
        }),
      );
      await waitFor(() => expect(result.current.view.isFinished).toBe(true));
      expect(client.getQueryData(gameQueries.finished(1).queryKey)).toEqual(summary);
    });
  });

  it("aborts the load of the previous game and ignores its late answer", async () => {
    const firstLoad = createDeferred<Response>();
    const secondLoad = createDeferred<Response>();
    fetchStub.respond("GET", "/api/game/1", () => firstLoad.promise);
    fetchStub.respond("GET", "/api/game/2", () => secondLoad.promise);
    acceptGame(buildGame(1));

    const { result, rerender } = renderHook(({ gameId }) => useGameSession(gameId), {
      wrapper: QueryClientWrapper,
      initialProps: { gameId: 1 },
    });

    expect(result.current.view.game?.id).toBe(1);

    rerender({ gameId: 2 });
    await waitFor(() => {
      expect(result.current.view.game).toBeNull();
    });
    const firstSignal = fetchStub.requests[0]?.init?.signal;
    expect(firstSignal?.aborted).toBe(true);

    secondLoad.resolve(
      createMockResponse({ body: buildGame(2), headers: { "content-type": "application/json" } }),
    );
    await waitFor(() => {
      expect(result.current.view.game?.id).toBe(2);
    });

    firstLoad.resolve(
      createMockResponse({
        body: buildGame(1, 100),
        headers: { "content-type": "application/json" },
      }),
    );
    await flushResponses();

    expect(result.current.view.game?.id).toBe(2);
    expect($gameData.get()?.id).toBe(2);
  });

  it("clears a finished cached game before the first load answers", () => {
    acceptGame({ ...buildGame(1), status: "finished" });
    fetchStub.respond("GET", "/api/game/1", () => new Promise(() => {}));
    renderHook(() => useGameSession(1), { wrapper: QueryClientWrapper });
    expect($gameData.get()).toBeNull();
  });
});
