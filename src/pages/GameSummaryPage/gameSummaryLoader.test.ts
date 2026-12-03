// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeLoaderArgs } from "@/test/loaderArgs";
import { createFetchStub } from "@/test/fetchStub";
import { queryClient as appQueryClient } from "@/shared/query/queryClient";
import { gameQueries } from "@/shared/query/game.queries";
import { gameSummaryLoader } from "./gameSummaryLoader";

let fetchStub: ReturnType<typeof createFetchStub>;

function finishedPlayer(playerId: number, username: string) {
  return { playerId, username, position: 1, placement: 1, roundsPlayed: 5, roundAverage: 60.2 };
}

describe("gameSummaryLoader", () => {
  beforeEach(() => {
    appQueryClient.clear();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    fetchStub.respond("GET", "/api/tablet/game", { body: { game: null, lastFinishedGameId: 42 } });
    fetchStub.respond("GET", "/api/game/42/finished", {
      body: { gameId: 42, winnerRoundsPlayed: 5, winnerRoundAverage: 60.2, finishedPlayers: [] },
    });
  });

  it("should fill the finishedGame cache before the page renders", async () => {
    fetchStub.respond("GET", "/api/game/42/finished", {
      body: {
        gameId: 42,
        winnerRoundsPlayed: 5,
        winnerRoundAverage: 60.2,
        finishedPlayers: [finishedPlayer(3, "Carol")],
      },
    });

    await gameSummaryLoader(makeLoaderArgs(new Request("http://x/"), { id: "42" }));

    expect(appQueryClient.getQueryData(gameQueries.finished(42).queryKey)).toEqual([
      finishedPlayer(3, "Carol"),
    ]);
  });

  it("should not request the game settings, which the summary does not read", async () => {
    fetchStub.respond("GET", "/api/game/42/finished", {
      body: {
        gameId: 42,
        winnerRoundsPlayed: 5,
        winnerRoundAverage: 60.2,
        finishedPlayers: [finishedPlayer(3, "Carol")],
      },
    });

    await gameSummaryLoader(makeLoaderArgs(new Request("http://x/"), { id: "42" }));

    expect(
      fetchStub.requests.filter((request) => request.path === "/api/game/42/settings"),
    ).toEqual([]);
  });

  it("should not fetch again when the game page already seeded the cache", async () => {
    appQueryClient.setQueryData(gameQueries.finished(42).queryKey, [finishedPlayer(3, "Carol")]);

    await gameSummaryLoader(makeLoaderArgs(new Request("http://x/"), { id: "42" }));

    expect(
      fetchStub.requests.filter((request) => request.path === "/api/game/42/finished"),
    ).toEqual([]);
  });

  it("should not throw when the fetch fails, so the page can show its Retry action", async () => {
    fetchStub.respond("GET", "/api/game/42/finished", () =>
      Promise.reject(new Error("network down")),
    );

    await expect(
      gameSummaryLoader(makeLoaderArgs(new Request("http://x/"), { id: "42" })),
    ).resolves.toBeNull();
  });

  it.each(["abc", "0", "-5", "1e3"])(
    "should throw a 404 response and send no request for the invalid game id %s",
    async (id) => {
      await expect(
        gameSummaryLoader(makeLoaderArgs(new Request("http://x/"), { id })),
      ).rejects.toMatchObject({ status: 404 });

      expect(fetchStub.requests.filter((request) => request.path === "/api/tablet/game")).toEqual(
        [],
      );
      expect(
        fetchStub.requests.filter((request) => request.path === "/api/game/42/finished"),
      ).toEqual([]);
      expect(
        fetchStub.requests.filter((request) => request.path === "/api/game/42/settings"),
      ).toEqual([]);
    },
  );
});
