// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeLoaderArgs } from "@/test/loaderArgs";
import { createFetchStub } from "@/test/fetchStub";
import { buildFinishedGame } from "@/shared/types/game.test-support";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import { queryClient as appQueryClient } from "@/shared/query/queryClient";
import { statsQueries } from "@/shared/query/statistics.queries";
import { gamesOverviewLoader } from "./gamesOverviewLoader";

let fetchStub: ReturnType<typeof createFetchStub>;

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

// ── gamesOverviewLoader tests ─────────────────────────────────────────────────
describe("gamesOverviewLoader", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(clientLogger, "error").mockImplementation(() => {});
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    appQueryClient.clear();
  });

  it("should fill the games overview query with limit=9 and offset=0 by default", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: GAMES.map((game) => ({ ...game })), total: 2 },
    });

    await gamesOverviewLoader(makeLoaderArgs(new Request("http://localhost/games")));

    expect(fetchStub.requests).toContainEqual(
      expect.objectContaining({
        method: "GET",
        path: "/api/games/overview?limit=9&offset=0",
        init: expect.objectContaining({ signal: expect.any(AbortSignal) }),
      }),
    );
    expect(
      appQueryClient.getQueryData(statsQueries.games({ limit: 9, offset: 0 }).queryKey),
    ).toEqual({ items: GAMES, total: 2 });
  });

  it("should read offset from URL search params", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=18", {
      body: { limit: 9, offset: 18, items: [], total: 0 },
    });

    await gamesOverviewLoader(makeLoaderArgs(new Request("http://localhost/games?offset=18")));

    expect(fetchStub.requests).toContainEqual(
      expect.objectContaining({
        method: "GET",
        path: "/api/games/overview?limit=9&offset=18",
        init: expect.objectContaining({ signal: expect.any(AbortSignal) }),
      }),
    );
  });

  it.each(["abc", "-9", "1.5"])(
    "should read the first page for the invalid offset %s",
    async (offset) => {
      fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
        body: { limit: 9, offset: 0, items: [], total: 0 },
      });

      await gamesOverviewLoader(
        makeLoaderArgs(new Request(`http://localhost/games?offset=${offset}`)),
      );

      expect(fetchStub.requests).toContainEqual(
        expect.objectContaining({
          method: "GET",
          path: "/api/games/overview?limit=9&offset=0",
          init: expect.objectContaining({ signal: expect.any(AbortSignal) }),
        }),
      );
    },
  );

  it("should not throw and should log when the API rejects", async () => {
    const failure = new Error("Network error");
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", () => Promise.reject(failure));

    await expect(
      gamesOverviewLoader(makeLoaderArgs(new Request("http://localhost/games"))),
    ).resolves.toBeNull();

    expect(clientLogger.error).toHaveBeenCalledWith("statistics.games-overview.fetch.failed", {
      context: { limit: 9, offset: 0 },
      error: expect.objectContaining({ originalError: failure }),
    });
  });
});
