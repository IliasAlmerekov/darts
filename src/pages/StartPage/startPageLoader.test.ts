// @vitest-environment jsdom
import type { LoaderFunctionArgs } from "react-router-dom";
import { QueryObserver } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeLoaderArgs } from "@/test/loaderArgs";
import { gameQueries } from "@/shared/query/game.queries";
import { queryClient } from "@/shared/query/queryClient";
import * as v from "valibot";
import { startPageLoader } from "./startPageLoader";

import * as store from "@/shared/store";
import * as gameApi from "@/shared/api/game";
import * as roomApi from "@/shared/api/room";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { buildBackendPlayer, buildGameThrowsResponse } from "@/shared/types/game.test-support";

type GameFixture = {
  id: number;
  status: "lobby" | "started" | "finished";
  players: Array<{ id: number; name: string; position: number }>;
  settings: { startScore: number; doubleOut: boolean; tripleOut: boolean };
};

const getGameThrowsResponse = vi.fn<() => Promise<GameFixture>>();
const getInvitationResponse = vi.fn<() => Promise<{ gameId: number; invitationLink: string }>>();
const getTabletGameResponse = vi.fn<() => Promise<gameApi.TabletGameResponse>>();
let getGameThrowsMock: ReturnType<typeof vi.spyOn>;
let getInvitationMock: ReturnType<typeof vi.spyOn>;
let getTabletGameMock: ReturnType<typeof vi.spyOn>;
let acceptGameMock: ReturnType<typeof vi.spyOn>;
let setInvitationMock: ReturnType<typeof vi.spyOn>;

// ── helpers ───────────────────────────────────────────────────────────────────

function makeArgs(id?: string, signal?: AbortSignal): LoaderFunctionArgs {
  return makeLoaderArgs(
    new Request(`http://localhost/start${id ? `/${id}` : ""}`, { signal: signal ?? null }),
    { id },
  );
}

function lobbyGame(gameId: number) {
  return {
    status: "lobby" as const,
    id: gameId,
    players: [],
    settings: { startScore: 501, doubleOut: false, tripleOut: false },
  };
}

function tabletGame(game: { id: number; status: "lobby" | "started" } | null) {
  return { game, lastFinishedGameId: null };
}

function redirectLocation(result: Response | null): string | null {
  if (!(result instanceof Response)) {
    return null;
  }

  return result.headers.get("Location");
}

// ── global reset — runs before every test ────────────────────────────────────

beforeEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  queryClient.clear();
  store.resetGameStore();
  store.resetRoomStore();
  getGameThrowsMock = vi.spyOn(gameApi, "getGameThrows");
  getInvitationMock = vi.spyOn(roomApi, "getInvitation");
  getTabletGameMock = vi.spyOn(gameApi, "getTabletGame");
  acceptGameMock = vi.spyOn(store, "acceptGame");
  setInvitationMock = vi.spyOn(store, "setInvitation");
  getTabletGameResponse.mockResolvedValue(tabletGame({ id: 42, status: "lobby" }));
  const fetchStub = createFetchStub();
  vi.stubGlobal("fetch", fetchStub.fetch);
  fetchStub.respond("GET", "/api/tablet/game", async () =>
    createMockResponse({
      headers: { "Content-Type": "application/json" },
      body: await getTabletGameResponse(),
    }),
  );
  fetchStub.respond("GET", "/api/game/42", async () => {
    const game = await getGameThrowsResponse();

    return createMockResponse({
      headers: { "Content-Type": "application/json" },
      body: buildGameThrowsResponse({
        ...game,
        players: game.players.map((player: { id: number; name: string; position: number }) =>
          buildBackendPlayer(player),
        ),
      }),
    });
  });
  fetchStub.respond("POST", "/api/invite/create/42", async () =>
    createMockResponse({
      headers: { "Content-Type": "application/json" },
      body: { success: true, ...(await getInvitationResponse()) },
    }),
  );
});

// ── tests ─────────────────────────────────────────────────────────────────────

describe("startPageLoader — follows the tablet game", () => {
  it("returns null without fetching when there is no id and no tablet game", async () => {
    getTabletGameResponse.mockResolvedValue(tabletGame(null));

    const result = await startPageLoader(makeArgs());

    expect(result).toBeNull();
    expect(getGameThrowsMock).not.toHaveBeenCalled();
  });

  it("redirects a URL without id to the lobby of the tablet game", async () => {
    const result = await startPageLoader(makeArgs());

    expect(redirectLocation(result)).toBe("/start/42");
  });

  it("redirects a foreign id to the lobby of the tablet game", async () => {
    const result = await startPageLoader(makeArgs("77"));

    expect(redirectLocation(result)).toBe("/start/42");
    expect(getGameThrowsMock).not.toHaveBeenCalled();
  });

  it.each(["abc", "0", "-5", "1e3"])(
    "throws a 404 response and sends no request for the invalid id %s",
    async (id) => {
      await expect(startPageLoader(makeArgs(id))).rejects.toMatchObject({ status: 404 });

      expect(getTabletGameMock).not.toHaveBeenCalled();
      expect(getGameThrowsMock).not.toHaveBeenCalled();
      expect(getInvitationMock).not.toHaveBeenCalled();
    },
  );

  it("redirects to the game page when the tablet game has started", async () => {
    getTabletGameResponse.mockResolvedValue(tabletGame({ id: 42, status: "started" }));

    const result = await startPageLoader(makeArgs("42"));

    expect(redirectLocation(result)).toBe("/game/42");
    expect(getGameThrowsMock).not.toHaveBeenCalled();
  });

  it("returns null without fetching when the tablet game read fails", async () => {
    getTabletGameResponse.mockRejectedValue(new Error("Network error"));

    const result = await startPageLoader(makeArgs("42"));

    expect(result).toBeNull();
    expect(getGameThrowsMock).not.toHaveBeenCalled();
    expect(acceptGameMock).not.toHaveBeenCalled();
  });
});

describe("startPageLoader — invitation already loaded", () => {
  it("returns null without fetching when invitation.gameId matches URL gameId", async () => {
    store.setInvitation({ gameId: 42, invitationLink: "/invite/42" });

    const result = await startPageLoader(makeArgs("42"));

    expect(result).toBeNull();
    expect(getGameThrowsMock).not.toHaveBeenCalled();
  });

  it("redirects to the game page when the tablet game has started, though the invitation holds the same game", async () => {
    store.setInvitation({ gameId: 42, invitationLink: "/invite/42" });
    getTabletGameResponse.mockResolvedValue(tabletGame({ id: 42, status: "started" }));

    const result = await startPageLoader(makeArgs("42"));

    expect(redirectLocation(result)).toBe("/game/42");
  });

  it("drops lobby players cached on an earlier visit, so the page reads them again", async () => {
    store.setInvitation({ gameId: 42, invitationLink: "/invite/42" });
    queryClient.setQueryData(gameQueries.roster(42).queryKey, [
      { id: 1, name: "Alice", position: 0 },
    ]);

    await startPageLoader(makeArgs("42"));

    expect(queryClient.getQueryData(gameQueries.roster(42).queryKey)).toBeUndefined();
  });

  it("keeps the lobby players while a page observes them", async () => {
    store.setInvitation({ gameId: 42, invitationLink: "/invite/42" });
    const { queryKey } = gameQueries.roster(42);
    const players = [{ id: 1, name: "Alice", position: 0 }];
    queryClient.setQueryData(queryKey, players);

    const observer = new QueryObserver(queryClient, {
      queryKey,
      queryFn: () => Promise.resolve(players),
      staleTime: Infinity,
    });

    const unsubscribe = observer.subscribe(() => {});

    await startPageLoader(makeArgs("42"));

    expect(queryClient.getQueryData(queryKey)).toEqual(players);
    unsubscribe();
  });
});

describe("startPageLoader — fetch and store update", () => {
  beforeEach(() => {
    getGameThrowsResponse.mockResolvedValue(lobbyGame(42));
    getInvitationResponse.mockResolvedValue({ gameId: 42, invitationLink: "/invite/42" });
  });

  it("calls getGameThrows with gameId and an AbortSignal", async () => {
    await startPageLoader(makeArgs("42"));

    expect(getGameThrowsMock).toHaveBeenCalledWith(42, expect.any(AbortSignal));
  });

  it("passes the same AbortSignal to both getGameThrows and getInvitation", async () => {
    await startPageLoader(makeArgs("42"));

    const throwsSignal = v.parse(v.instance(AbortSignal), getGameThrowsMock.mock.calls[0]?.[1]);
    const invitationSignal = v.parse(v.instance(AbortSignal), getInvitationMock.mock.calls[0]?.[1]);

    expect(throwsSignal).toBeInstanceOf(AbortSignal);
    expect(invitationSignal).toBe(throwsSignal);
  });

  it("calls acceptGame with fetched game data", async () => {
    await startPageLoader(makeArgs("42"));

    expect(acceptGameMock).toHaveBeenCalledWith(expect.objectContaining(lobbyGame(42)));
  });

  it("calls setInvitation after successful fetch", async () => {
    await startPageLoader(makeArgs("42"));

    expect(setInvitationMock).toHaveBeenCalledWith({ gameId: 42, invitationLink: "/invite/42" });
  });

  it("passes the fetched players to the store", async () => {
    getGameThrowsResponse.mockResolvedValue({
      ...lobbyGame(42),
      players: [
        { id: 2, name: "Bob", position: 1 },
        { id: 1, name: "Alice", position: 0 },
      ],
    });

    await startPageLoader(makeArgs("42"));

    expect(acceptGameMock).toHaveBeenCalledWith(
      expect.objectContaining({
        players: [
          expect.objectContaining({ id: 2, name: "Bob", position: 1 }),
          expect.objectContaining({ id: 1, name: "Alice", position: 0 }),
        ],
      }),
    );
  });

  it("returns null on full success", async () => {
    const result = await startPageLoader(makeArgs("42"));
    expect(result).toBeNull();
  });
});

describe("startPageLoader — game left the lobby between the reads", () => {
  it("redirects to the game page without storing the game when it has started", async () => {
    getGameThrowsResponse.mockResolvedValue({
      status: "started",
      id: 42,
      players: [],
      settings: { startScore: 501, doubleOut: false, tripleOut: false },
    });

    const result = await startPageLoader(makeArgs("42"));

    expect(redirectLocation(result)).toBe("/game/42");
    expect(acceptGameMock).not.toHaveBeenCalled();
  });

  it("returns null without storing the game when it has finished", async () => {
    getGameThrowsResponse.mockResolvedValue({
      status: "finished",
      id: 42,
      players: [],
      settings: { startScore: 501, doubleOut: false, tripleOut: false },
    });

    const result = await startPageLoader(makeArgs("42"));

    expect(result).toBeNull();
    expect(acceptGameMock).not.toHaveBeenCalled();
  });
});

describe("startPageLoader — getGameThrows error handling", () => {
  it("returns null without storing the game on network error", async () => {
    getGameThrowsResponse.mockRejectedValue(new Error("Network error"));

    const result = await startPageLoader(makeArgs("42"));

    expect(result).toBeNull();
    expect(acceptGameMock).not.toHaveBeenCalled();
  });

  it("re-throws AbortError so React Router can handle navigation cancellation", async () => {
    // The navigation is cancelled after the tablet game read, while this request runs.
    const controller = new AbortController();
    getGameThrowsResponse.mockImplementation(() => {
      const error = new Error("Aborted");
      error.name = "AbortError";
      controller.abort(error);

      return Promise.reject(error);
    });

    await expect(startPageLoader(makeArgs("42", controller.signal))).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

describe("startPageLoader — getInvitation error handling", () => {
  beforeEach(() => {
    getGameThrowsResponse.mockResolvedValue(lobbyGame(42));
  });

  it("keeps the game data and stores no invitation when getInvitation fails", async () => {
    getInvitationResponse.mockRejectedValue(new Error("Network error"));

    const result = await startPageLoader(makeArgs("42"));

    expect(result).toBeNull();
    expect(acceptGameMock).toHaveBeenCalled();
    expect(setInvitationMock).not.toHaveBeenCalled();
  });

  it("re-throws AbortError from getInvitation", async () => {
    // The navigation is cancelled after the tablet game read, while this request runs.
    const controller = new AbortController();
    getInvitationResponse.mockImplementation(() => {
      const error = new Error("Aborted");
      error.name = "AbortError";
      controller.abort(error);

      return Promise.reject(error);
    });

    await expect(startPageLoader(makeArgs("42", controller.signal))).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
