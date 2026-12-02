// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockResponse } from "@/shared/api/test-utils";
import { createFetchStub } from "@/test/fetchStub";
import { gameQueries } from "@/shared/query/game.queries";
import { queryClient } from "@/shared/query/queryClient";
import { $gameData, acceptGame } from "@/shared/store";
import {
  buildGameSettingsResponse,
  buildGameThrowsResponse,
} from "@/shared/types/game.test-support";
import { startLobbyGame } from "./startLobbyGame";

const game = buildGameThrowsResponse();
const settings = buildGameSettingsResponse();

describe("startLobbyGame", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  beforeEach(() => {
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    queryClient.clear();
    acceptGame(game);
    queryClient.setQueryData(gameQueries.tablet().queryKey, {
      game: null,
      lastFinishedGameId: null,
    });
  });
  it("clears the game and invalidates the tablet after the start", async () => {
    fetchStub.respond("POST", "/api/game/1/start", { body: game });
    await startLobbyGame(1, settings);
    expect($gameData.get()).toBeNull();
    expect(queryClient.getQueryState(gameQueries.tablet().queryKey)?.isInvalidated).toBe(true);
  });
  it("preserves the game and tablet when the start fails", async () => {
    fetchStub.respond("POST", "/api/game/1/start", () => Promise.reject(new Error("failed")));
    await expect(startLobbyGame(1, settings)).rejects.toMatchObject({
      originalError: expect.objectContaining({ message: "failed" }),
    });
    expect($gameData.get()).toEqual(game);
    expect(queryClient.getQueryState(gameQueries.tablet().queryKey)?.isInvalidated).toBe(false);
  });
  it("keeps a different game loaded while the start request is pending", async () => {
    let finish: (value: Response) => void = () => {};

    fetchStub.respond(
      "POST",
      "/api/game/1/start",
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = startLobbyGame(1, settings);
    const newerGame = buildGameThrowsResponse({ id: 2 });
    acceptGame(newerGame);
    finish(createMockResponse({ body: game, headers: { "content-type": "application/json" } }));
    await pending;
    expect($gameData.get()).toEqual(newerGame);
    expect(queryClient.getQueryState(gameQueries.tablet().queryKey)?.isInvalidated).toBe(true);
  });
});
