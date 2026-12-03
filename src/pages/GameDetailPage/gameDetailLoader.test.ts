// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeLoaderArgs } from "@/test/loaderArgs";
import { createFetchStub } from "@/test/fetchStub";
import type { FinishedPlayerResponse } from "@/shared/api/game";
import { gameQueries } from "@/shared/query/game.queries";
import { queryClient as appQueryClient } from "@/shared/query/queryClient";
import { gameDetailLoader } from "./gameDetailLoader";

let fetchStub: ReturnType<typeof createFetchStub>;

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

describe("gameDetailLoader", () => {
  beforeEach(() => {
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    appQueryClient.clear();
  });

  it("should fill the finishedGame query when the route id is valid", async () => {
    const players = [buildFinishedPlayer({ username: "Alice", roundAverage: 75 })];
    fetchStub.respond("GET", "/api/game/42/finished", {
      body: {
        gameId: 42,
        winnerRoundsPlayed: 4,
        winnerRoundAverage: 75,
        finishedPlayers: players.map((player) => ({ ...player })),
      },
    });

    await gameDetailLoader(makeLoaderArgs(new Request("http://localhost/"), { id: "42" }));

    expect(fetchStub.requests).toEqual([
      expect.objectContaining({
        method: "GET",
        path: "/api/game/42/finished",
        init: expect.objectContaining({ signal: expect.any(AbortSignal) }),
      }),
    ]);
    expect(appQueryClient.getQueryData(gameQueries.finished(42).queryKey)).toEqual(players);
  });

  it("should make no request when the summary page already cached the finished game", async () => {
    appQueryClient.setQueryData(gameQueries.finished(42).queryKey, [buildFinishedPlayer()]);

    await gameDetailLoader(makeLoaderArgs(new Request("http://localhost/"), { id: "42" }));

    expect(fetchStub.requests).toEqual([]);
  });

  it.each(["abc", "0", "-5", "1e3", "1.5"])(
    "should throw a 404 Response and send no request when the route id is %s",
    async (id) => {
      await expect(
        gameDetailLoader(makeLoaderArgs(new Request("http://localhost/"), { id })),
      ).rejects.toMatchObject({ status: 404 });

      expect(fetchStub.requests).toEqual([]);
    },
  );

  it("should reject when the fetch fails, so the route error boundary shows it", async () => {
    fetchStub.respond("GET", "/api/game/42/finished", () =>
      Promise.reject(new Error("network down")),
    );

    await expect(
      gameDetailLoader(makeLoaderArgs(new Request("http://localhost/"), { id: "42" })),
    ).rejects.toMatchObject({
      originalError: expect.objectContaining({ message: "network down" }),
    });
  });
});
