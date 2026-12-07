// @vitest-environment jsdom

// Regression tests for the throw sync rules in ADR 0003.

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
  createMemoryRouter,
  useLocation,
} from "react-router-dom";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as v from "valibot";
import { ApiError } from "@/shared/api";
import type { ThrowAckResponse, UndoAckResponse, GameThrowsResponse } from "@/shared/api/game";
import * as gameApi from "@/shared/api/game";
import { createFetchStub } from "@/test/fetchStub";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import { createMockResponse } from "@/shared/api/test-utils";
import { acceptGame } from "@/shared/store";
import { gameQueries } from "@/shared/query/game.queries";
import { queryClient } from "@/shared/query/queryClient";
import { buildBackendPlayer, buildGameThrowsResponse } from "@/shared/types/game.test-support";
import * as gameStore from "@/shared/store/game-state";
import { QueryClientWrapper } from "@/test/QueryClientWrapper";
import GamePage from ".";

const getGameThrowsResponse = vi.fn<(id: number) => Promise<GameThrowsResponse>>();
const recordThrowResponse = vi.fn<() => Promise<ThrowAckResponse>>();
const undoLastThrowResponse = vi.fn<() => Promise<UndoAckResponse>>();
const updateGameSettingsResponse = vi.fn<() => Promise<gameApi.GameSettingsResponse>>();
let recordThrowMock: ReturnType<typeof vi.spyOn>;
let undoLastThrowMock: ReturnType<typeof vi.spyOn>;
let fetchStub: ReturnType<typeof createFetchStub>;

/** Sent as `X-Game-State-Version` with every game load; `null` sends no version header. */
let loadedStateVersion: string | null = null;
const playedSounds: Array<string> = [];

const GAME_ID = 4;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (cause: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;

  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

function buildGame(scores: { alice: number; bob: number }): GameThrowsResponse {
  return buildGameThrowsResponse({
    id: GAME_ID,
    settings: { startScore: 301, doubleOut: false, tripleOut: false },
    players: [
      buildBackendPlayer({
        id: 1,
        name: "Alice",
        score: scores.alice,
        isActive: true,
        position: null,
      }),
      buildBackendPlayer({
        id: 2,
        name: "Bob",
        score: scores.bob,
        position: scores.bob === 0 ? 1 : null,
      }),
    ],
  });
}

function buildGameWithAliceThrow(): GameThrowsResponse {
  const game = buildGame({ alice: 281, bob: 301 });

  return {
    ...game,
    players: game.players.map((player) =>
      player.id === 1
        ? {
            ...player,
            throwsInCurrentRound: 1,
            currentRoundThrows: [{ value: 20, isDouble: false, isTriple: false, isBust: false }],
          }
        : player,
    ),
  };
}

function buildThrowAck(scores: { alice: number; bob: number }): ThrowAckResponse {
  return {
    type: "ack",
    success: true,
    gameId: GAME_ID,
    stateVersion: "v2",
    throw: null,
    scoreboardDelta: {
      changedPlayers: [
        {
          playerId: 1,
          name: "Alice",
          score: scores.alice,
          isActive: true,
          isGuest: false,
          isBust: null,
        },
        {
          playerId: 2,
          name: "Bob",
          score: scores.bob,
          isActive: false,
          isGuest: false,
          isBust: null,
        },
      ],
      winnerId: null,
      status: "started",
      currentRound: 1,
    },
    serverTs: "2026-10-23T10:00:00Z",
  };
}

function buildUndoAck(scores: { alice: number; bob: number }): UndoAckResponse {
  const { type, success, gameId, stateVersion, scoreboardDelta, serverTs } = buildThrowAck(scores);

  return { type, success, gameId, stateVersion, scoreboardDelta, serverTs };
}

/**
 * The ack for Alice's checkout from 19, as the backend sends it: the throw leaves one active
 * player, so the server finishes the game in the same request and normalizes the positions.
 */
function buildWinningAck(): ThrowAckResponse {
  const ack = buildThrowAck({ alice: 0, bob: 301 });
  ack.scoreboardDelta = {
    changedPlayers: [
      {
        playerId: 1,
        name: "Alice",
        score: 0,
        isActive: false,
        isGuest: false,
        isBust: null,
        position: 1,
      },
      {
        playerId: 2,
        name: "Bob",
        score: 301,
        isActive: true,
        isGuest: false,
        isBust: null,
        position: 2,
      },
    ],
    winnerId: 1,
    status: "finished",
    currentRound: 1,
  };

  return ack;
}

/** Shows the game id and state version the game page passed to the summary in the location state. */
function SummaryProbe(): React.JSX.Element {
  const location = useLocation();
  const state = v.safeParse(v.object({ finishedGameId: v.number() }), location.state);
  const finishedGameId = state.success ? String(state.output.finishedGameId) : "none";
  const version = v.safeParse(v.object({ stateVersion: v.string() }), location.state);

  return (
    <>
      <p>Summary page for game {finishedGameId}</p>
      <p>Summary state version {version.success ? version.output.stateVersion : "none"}</p>
    </>
  );
}

/** The `If-Match` header of each throw and undo request, in order. */
function sentIfMatchHeaders(): Array<string | null> {
  return fetchStub.requests
    .filter((request) => request.path.endsWith("/throw/delta"))
    .map((request) => new Headers(request.init?.headers).get("If-Match"));
}

function throwNotAllowed(): ApiError {
  return new ApiError("Conflict", { status: 409, data: { error: "GAME_THROW_NOT_ALLOWED" } });
}

function serverError(): ApiError {
  return new ApiError("Request failed", { status: 500, data: { error: "INTERNAL_ERROR" } });
}

function stateVersionConflict(): ApiError {
  return new ApiError("Conflict", { status: 409, data: { error: "GAME_STATE_VERSION_MISMATCH" } });
}

function renderGamePage(): void {
  render(
    <MemoryRouter initialEntries={[`/game/${GAME_ID}`]}>
      <Routes>
        <Route path="/game/:id" element={<GamePage />} />
        <Route path="/summary/:id" element={<SummaryProbe />} />
      </Routes>
    </MemoryRouter>,
    { wrapper: QueryClientWrapper },
  );
}

function tap(name: string): void {
  fireEvent.click(screen.getByRole("button", { name }));
}

function playerCard(name: string): HTMLElement {
  return screen.getByRole("group", { name });
}

async function openGame(game: GameThrowsResponse): Promise<void> {
  getGameThrowsResponse.mockResolvedValue(game);
  renderGamePage();
  await screen.findByRole("group", { name: "Alice" });
}

let originalScrollIntoView: typeof HTMLElement.prototype.scrollIntoView | undefined;

beforeAll(() => {
  originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterAll(() => {
  if (originalScrollIntoView !== undefined) {
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView;

    return;
  }

  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

beforeEach(() => {
  vi.restoreAllMocks();
  getGameThrowsResponse.mockReset();
  recordThrowResponse.mockReset();
  undoLastThrowResponse.mockReset();
  updateGameSettingsResponse.mockReset();
  recordThrowMock = vi.spyOn(gameApi, "recordThrow");
  undoLastThrowMock = vi.spyOn(gameApi, "undoLastThrow");
  playedSounds.length = 0;
  vi.stubGlobal(
    "Audio",
    class {
      volume = 0;
      currentTime = 0;
      readyState = 1;
      error = null;
      constructor(private readonly src: string) {}
      play() {
        playedSounds.push(this.src);

        return Promise.resolve();
      }
      pause() {}
      addEventListener() {}
    },
  );
  fetchStub = createFetchStub();
  vi.stubGlobal("fetch", fetchStub.fetch);
  loadedStateVersion = null;

  async function response<T>(
    action: () => Promise<T>,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    try {
      const body = await action();

      return createMockResponse({
        body: JSON.stringify(body),
        headers: { "content-type": "application/json", ...headers },
      });
    } catch (error) {
      if (error instanceof ApiError && error.status > 0) {
        return createMockResponse({
          status: error.status,
          body: JSON.stringify(error.data),
          headers: { "content-type": "application/json" },
        });
      }

      throw error;
    }
  }

  for (const id of [4, 5]) {
    fetchStub.respond("GET", `/api/game/${id}`, () =>
      response(
        () => getGameThrowsResponse(id),
        loadedStateVersion === null ? {} : { "X-Game-State-Version": loadedStateVersion },
      ),
    );
    fetchStub.respond("POST", `/api/game/${id}/throw/delta`, () => response(recordThrowResponse));
    fetchStub.respond("DELETE", `/api/game/${id}/throw/delta`, () =>
      response(undoLastThrowResponse),
    );
    fetchStub.respond("PATCH", `/api/game/${id}/settings`, () =>
      response(updateGameSettingsResponse),
    );
  }

  window.sessionStorage.clear();
  gameStore.resetGameStore();
});

describe("GamePage throw sync", () => {
  // #96
  it("rolls back a rejected winning throw and opens no summary", async () => {
    const winningThrow = createDeferred<ThrowAckResponse>();
    recordThrowResponse.mockReturnValueOnce(winningThrow.promise);
    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 19, bob: 301 }));
    await openGame(buildGame({ alice: 19, bob: 301 }));

    tap("19");
    await waitFor(() => {
      expect(recordThrowMock).toHaveBeenCalledTimes(1);
    });

    winningThrow.reject(stateVersionConflict());

    await waitFor(() => {
      expect(
        within(playerCard("Alice")).getByText("19", { selector: "div:not([aria-hidden])" }),
      ).toBeTruthy();
    });
    expect(screen.queryByText(/Summary page/)).toBeNull();
  });

  // ADR 0003: the overlay shows at once and closes again when the server rejects the checkout.
  it("closes the finish overlay and rolls back when a checkout with 3 players is rejected", async () => {
    const checkout = createDeferred<ThrowAckResponse>();
    recordThrowResponse.mockReturnValueOnce(checkout.promise);
    const twoPlayerGame = buildGame({ alice: 19, bob: 301 });

    const game: GameThrowsResponse = {
      ...twoPlayerGame,
      players: [
        ...twoPlayerGame.players,
        buildBackendPlayer({ id: 3, name: "Carol", score: 301, position: null }),
      ],
    };

    getGameThrowsResponse.mockResolvedValue(game);
    await openGame(game);

    tap("19");
    expect(screen.getByText("Player Finished!")).toBeTruthy();

    checkout.reject(stateVersionConflict());

    await waitFor(() => {
      expect(screen.queryByText("Player Finished!")).toBeNull();
    });
    expect(
      within(playerCard("Alice")).getByText("19", { selector: "div:not([aria-hidden])" }),
    ).toBeTruthy();
    expect(screen.queryByText(/Summary page/)).toBeNull();
  });

  // #96: the server finishes the game with the winning throw, so its ack is the signal.
  it("opens the summary once the winning throw ack says the game is finished", async () => {
    const winningThrow = createDeferred<ThrowAckResponse>();
    recordThrowResponse.mockReturnValueOnce(winningThrow.promise);
    await openGame(buildGame({ alice: 19, bob: 301 }));

    tap("19");
    await waitFor(() => {
      expect(recordThrowMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText(/Summary page/)).toBeNull();

    winningThrow.resolve(buildWinningAck());

    expect(await screen.findByText(`Summary page for game ${GAME_ID}`)).toBeTruthy();
  });

  // The server finishes the game with the winning throw and would reject a tap for Bob.
  it("disables throw input after the winning throw while its ack is on the way", async () => {
    const winningThrow = createDeferred<ThrowAckResponse>();
    recordThrowResponse.mockReturnValueOnce(winningThrow.promise);
    await openGame(buildGame({ alice: 19, bob: 301 }));

    tap("19");
    await waitFor(() => {
      expect(recordThrowMock).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    tap("20");
    expect(recordThrowMock).toHaveBeenCalledTimes(1);
  });

  // #95
  it("opens no summary when the winning throw ack arrives after the page moved to another game", async () => {
    const winningThrow = createDeferred<ThrowAckResponse>();
    recordThrowResponse.mockReturnValueOnce(winningThrow.promise);
    getGameThrowsResponse.mockImplementation((id) =>
      Promise.resolve({ ...buildGame({ alice: 19, bob: 301 }), id }),
    );

    const router = createMemoryRouter(
      [
        { path: "/game/:id", element: <GamePage /> },
        { path: "/summary/:id", element: <SummaryProbe /> },
      ],
      { initialEntries: [`/game/${GAME_ID}`] },
    );

    render(<RouterProvider router={router} />, { wrapper: QueryClientWrapper });
    await screen.findByRole("group", { name: "Alice" });

    tap("19");
    await waitFor(() => {
      expect(recordThrowMock).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      await router.navigate("/game/5");
    });
    await screen.findByRole("group", { name: "Alice" });

    await act(async () => {
      winningThrow.resolve(buildWinningAck());
      await winningThrow.promise;
    });

    expect(router.state.location.pathname).toBe("/game/5");
    expect(screen.queryByText(/Summary page/)).toBeNull();
  });

  it("opens the summary for a game the server already finished", async () => {
    getGameThrowsResponse.mockResolvedValue({
      ...buildGame({ alice: 0, bob: 301 }),
      status: "finished",
      winnerId: 1,
    });
    renderGamePage();

    expect(await screen.findByText(`Summary page for game ${GAME_ID}`)).toBeTruthy();
  });

  it("rolls back the next player's throws when a throw of the previous player is rejected", async () => {
    const firstThrow = createDeferred<ThrowAckResponse>();
    recordThrowResponse.mockReturnValueOnce(firstThrow.promise);
    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 301, bob: 301 }));
    await openGame(buildGame({ alice: 301, bob: 301 }));

    tap("20");
    tap("20");
    tap("20");
    tap("5");
    expect(within(playerCard("Alice")).getByText("241")).toBeTruthy();
    expect(within(playerCard("Bob")).getByText("296")).toBeTruthy();

    firstThrow.reject(serverError());

    expect(await screen.findByText(/not saved/i)).toBeTruthy();
    expect(within(playerCard("Alice")).getByText("301")).toBeTruthy();
    expect(within(playerCard("Bob")).getByText("301")).toBeTruthy();
    expect(recordThrowMock).toHaveBeenCalledTimes(1);
  });

  // #123
  it("removes a throw that has not been sent yet on undo, without a request", async () => {
    const firstThrow = createDeferred<ThrowAckResponse>();
    recordThrowResponse.mockReturnValueOnce(firstThrow.promise);
    await openGame(buildGame({ alice: 301, bob: 301 }));

    tap("20");
    tap("5");
    expect(within(playerCard("Alice")).getByText("276")).toBeTruthy();

    tap("Undo");
    await waitFor(() => {
      expect(within(playerCard("Alice")).getByText("281")).toBeTruthy();
    });

    // Let the queue handle the ack and send whatever it still holds before asserting.
    await act(async () => {
      firstThrow.resolve(buildThrowAck({ alice: 281, bob: 301 }));
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(within(playerCard("Alice")).getByText("281")).toBeTruthy();
    expect(recordThrowMock).toHaveBeenCalledTimes(1);
    expect(undoLastThrowMock).not.toHaveBeenCalled();
  });

  // #105
  it("accepts six unconfirmed throws, then disables throw input while syncing", async () => {
    recordThrowResponse.mockReturnValue(new Promise<ThrowAckResponse>(() => {}));
    await openGame(buildGame({ alice: 301, bob: 301 }));

    for (let throwCount = 0; throwCount < 6; throwCount += 1) {
      tap("20");
    }

    expect(within(playerCard("Alice")).getByText("241")).toBeTruthy();
    expect(within(playerCard("Bob")).getByText("241")).toBeTruthy();
    expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/syncing/i)).toBeTruthy();
  });

  // #98
  it("keeps input disabled after a failed sync until Retry reloads the game", async () => {
    recordThrowResponse.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await openGame(buildGame({ alice: 301, bob: 301 }));
    getGameThrowsResponse.mockRejectedValue(new TypeError("Failed to fetch"));
    getGameThrowsResponse.mockRejectedValue(new TypeError("Failed to fetch"));

    tap("20");

    const retryButton = await screen.findByRole("button", { name: "Retry" });
    expect(screen.getByText(/not saved/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(true);

    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 301, bob: 301 }));
    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 301, bob: 301 }));
    fireEvent.click(retryButton);

    // Input can come back before the reload answers, so wait for the reloaded score too.
    await waitFor(() => {
      expect(within(playerCard("Alice")).getByText("301")).toBeTruthy();
      expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(false);
    });
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("shows the server's game after it refuses a throw", async () => {
    const errorLog = vi.spyOn(clientLogger, "error");
    recordThrowResponse.mockRejectedValueOnce(
      new ApiError("Request failed", { status: 409, data: { error: "GAME_THROW_NOT_ALLOWED" } }),
    );
    await openGame(buildGame({ alice: 301, bob: 301 }));
    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 250, bob: 301 }));

    tap("20");

    expect(await screen.findByText(/not saved/i)).toBeTruthy();
    expect(within(playerCard("Alice")).getByText("250")).toBeTruthy();
    expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(false);
    expect(playedSounds.some((src) => src.includes("error"))).toBe(true);
    expect(errorLog).toHaveBeenCalledWith("game.sync.failed", expect.anything());
  });

  it("plays the error sound when the reload after a refused throw fails", async () => {
    recordThrowResponse.mockRejectedValueOnce(throwNotAllowed());
    await openGame(buildGame({ alice: 301, bob: 301 }));
    getGameThrowsResponse.mockRejectedValue(new TypeError("Failed to fetch"));

    tap("20");

    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
    expect(playedSounds.some((src) => src.includes("error"))).toBe(true);
  });

  it("keeps throw and undo input disabled until the first load answers, also with a cached game", async () => {
    const firstLoad = createDeferred<GameThrowsResponse>();
    getGameThrowsResponse.mockReturnValueOnce(firstLoad.promise);
    // Alice holds a throw, so Undo is enabled once the load answers.
    const gameWithThrow = buildGameWithAliceThrow();
    acceptGame(gameWithThrow);
    renderGamePage();

    expect(within(playerCard("Alice")).getByText("281")).toBeTruthy();
    expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);

    await act(async () => {
      firstLoad.resolve(gameWithThrow);
      await firstLoad.promise;
    });

    expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
  });

  // #98: a cached copy keeps the scoreboard on screen, so the failure needs the status line.
  it("offers Retry when the first load fails while the store shows the game", async () => {
    getGameThrowsResponse
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(buildGame({ alice: 250, bob: 301 }));
    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 250, bob: 301 }));
    acceptGame(buildGame({ alice: 281, bob: 301 }));
    renderGamePage();

    const retryButton = await screen.findByRole("button", { name: "Retry" });
    // No tap was lost, so the page says the load failed instead of "not saved".
    expect(screen.getByRole("status").textContent).toContain("Could not load the game.");
    expect(screen.getByRole("status").textContent).not.toMatch(/not saved/i);
    expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(within(playerCard("Alice")).getByText("250")).toBeTruthy();
      expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(false);
    });
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    // No tap was lost: the failed load sent no throw, so the page has nothing to report.
    expect(screen.getByRole("status").textContent).not.toMatch(/not saved/i);
  });

  // The summary's Undo reopens the game on the server and leaves the finished copy in the store.
  it("loads a game the summary reopened instead of returning to the summary", async () => {
    acceptGame({ ...buildGame({ alice: 0, bob: 40 }), status: "finished", winnerId: 1 });
    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 20, bob: 40 }));
    renderGamePage();

    await waitFor(() => {
      expect(
        within(playerCard("Alice")).getByText("20", { selector: "div:not([aria-hidden])" }),
      ).toBeTruthy();
    });
    expect(screen.queryByText(/Summary page/)).toBeNull();
  });

  it("keeps the sync status region on the page while idle and puts the failure in it", async () => {
    recordThrowResponse.mockRejectedValueOnce(serverError());
    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 301, bob: 301 }));
    await openGame(buildGame({ alice: 301, bob: 301 }));

    expect(screen.getByRole("status").textContent).toBe("");

    tap("20");

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toMatch(/not saved/i);
    });
  });

  it("plays the undo sound on the tap, before the server answers", async () => {
    recordThrowResponse.mockReturnValue(new Promise<ThrowAckResponse>(() => {}));
    await openGame(buildGame({ alice: 301, bob: 301 }));

    tap("20");
    tap("Undo");

    expect(playedSounds).toContain("/sounds/undo-sound.mp3");
  });
});

// #321: the server locks the out rule once the game has a throw.
// #580
describe("GamePage state version", () => {
  it("sends the version of the game load as If-Match with the first throw", async () => {
    loadedStateVersion = "v1";
    recordThrowResponse.mockResolvedValueOnce(buildThrowAck({ alice: 281, bob: 301 }));
    await openGame(buildGame({ alice: 301, bob: 301 }));

    tap("20");

    await waitFor(() => {
      expect(sentIfMatchHeaders()).toEqual(['"v1"']);
    });
  });

  it("sends the version of the last ack with the next throw and undo", async () => {
    loadedStateVersion = "v1";
    recordThrowResponse
      .mockResolvedValueOnce(buildThrowAck({ alice: 281, bob: 301 }))
      .mockResolvedValueOnce({ ...buildThrowAck({ alice: 261, bob: 301 }), stateVersion: "v3" });
    undoLastThrowResponse.mockResolvedValueOnce({
      ...buildUndoAck({ alice: 281, bob: 301 }),
      stateVersion: "v4",
    });
    await openGame(buildGame({ alice: 301, bob: 301 }));

    // The queue sends the second throw once the first ack is in, and the undo after that.
    tap("20");
    tap("20");
    await waitFor(() => {
      expect(sentIfMatchHeaders()).toHaveLength(2);
    });
    tap("Undo");

    await waitFor(() => {
      expect(sentIfMatchHeaders()).toEqual(['"v1"', '"v2"', '"v3"']);
    });
  });

  it("sends no If-Match when the game load carried no version", async () => {
    recordThrowResponse.mockResolvedValueOnce(buildThrowAck({ alice: 281, bob: 301 }));
    await openGame(buildGame({ alice: 301, bob: 301 }));

    tap("20");

    await waitFor(() => {
      expect(sentIfMatchHeaders()).toEqual([null]);
    });
  });

  it("reloads the server's game without an error after a stale throw", async () => {
    loadedStateVersion = "v1";
    recordThrowResponse.mockRejectedValueOnce(stateVersionConflict());
    await openGame(buildGame({ alice: 301, bob: 301 }));
    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 250, bob: 301 }));

    tap("20");

    await waitFor(() => {
      expect(within(playerCard("Alice")).getByText("250")).toBeTruthy();
      expect(screen.getByRole("button", { name: "20" }).hasAttribute("disabled")).toBe(false);
    });
    expect(screen.queryByText(/not saved/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(playedSounds.some((src) => src.includes("error"))).toBe(false);
  });

  it("reloads the server's game without an error after a stale undo", async () => {
    loadedStateVersion = "v1";
    undoLastThrowResponse.mockRejectedValueOnce(stateVersionConflict());
    await openGame(buildGameWithAliceThrow());
    getGameThrowsResponse.mockResolvedValue(buildGame({ alice: 250, bob: 301 }));

    tap("Undo");

    await waitFor(() => {
      expect(within(playerCard("Alice")).getByText("250")).toBeTruthy();
    });
    expect(screen.queryByText(/not saved/i)).toBeNull();
    expect(playedSounds.some((src) => src.includes("error"))).toBe(false);
  });

  it("follows the finished game without an error when a repeated checkout is not allowed", async () => {
    loadedStateVersion = "v1";
    recordThrowResponse.mockRejectedValueOnce(throwNotAllowed());
    await openGame(buildGame({ alice: 19, bob: 301 }));
    loadedStateVersion = "v9";
    getGameThrowsResponse.mockResolvedValue({
      ...buildGame({ alice: 0, bob: 301 }),
      status: "finished",
      winnerId: 1,
    });

    tap("19");

    expect(await screen.findByText(`Summary page for game ${GAME_ID}`)).toBeTruthy();
    expect(screen.getByText("Summary state version v9")).toBeTruthy();
    expect(playedSounds.some((src) => src.includes("error"))).toBe(false);
  });

  it("passes the version of the winning throw ack to the summary", async () => {
    loadedStateVersion = "v1";
    recordThrowResponse.mockResolvedValueOnce({ ...buildWinningAck(), stateVersion: "v7" });
    await openGame(buildGame({ alice: 19, bob: 301 }));

    tap("19");

    expect(await screen.findByText("Summary state version v7")).toBeTruthy();
  });

  it("keeps no version from a load that answers after saved settings", async () => {
    loadedStateVersion = "v1";
    const firstLoad = createDeferred<GameThrowsResponse>();
    getGameThrowsResponse.mockReturnValueOnce(firstLoad.promise);
    updateGameSettingsResponse.mockResolvedValueOnce({
      gameId: GAME_ID,
      status: "started",
      startScore: 301,
      doubleOut: true,
      tripleOut: false,
    });
    recordThrowResponse.mockResolvedValueOnce(buildThrowAck({ alice: 281, bob: 301 }));
    const game = buildGame({ alice: 301, bob: 301 });
    acceptGame(game);
    renderGamePage();

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    tap("Save");
    await waitFor(() => expect(gameStore.$gameData.get()?.settings.doubleOut).toBe(true));
    await act(async () => {
      firstLoad.resolve(game);
      await firstLoad.promise;
    });
    tap("20");

    await waitFor(() => {
      expect(sentIfMatchHeaders()).toEqual([null]);
    });
  });

  it("sends no If-Match with the first throw after saved settings", async () => {
    loadedStateVersion = "v1";
    updateGameSettingsResponse.mockResolvedValueOnce({
      gameId: GAME_ID,
      status: "started",
      startScore: 301,
      doubleOut: true,
      tripleOut: false,
    });
    recordThrowResponse.mockResolvedValueOnce(buildThrowAck({ alice: 281, bob: 301 }));
    await openGame(buildGame({ alice: 301, bob: 301 }));

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    tap("Save");
    await waitFor(() => expect(gameStore.$gameData.get()?.settings.doubleOut).toBe(true));
    tap("20");

    await waitFor(() => {
      expect(sentIfMatchHeaders()).toEqual([null]);
    });
  });
});

describe("GamePage settings lock", () => {
  it("mirrors saved settings to the game store and query", async () => {
    const settings = { startScore: 301, doubleOut: true, tripleOut: false };
    updateGameSettingsResponse.mockResolvedValueOnce({
      gameId: GAME_ID,
      status: "started",
      ...settings,
    });
    await openGame(buildGame({ alice: 301, bob: 301 }));

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    tap("Save");

    await waitFor(() => expect(gameStore.$gameData.get()?.settings).toMatchObject(settings));
    expect(queryClient.getQueryData(gameQueries.settings(GAME_ID).queryKey)).toMatchObject(
      settings,
    );
  });

  function settingsButton(): HTMLElement {
    return screen.getByRole("button", { name: "Settings" });
  }

  it("disables Settings while retrying a failed load without a cached game", async () => {
    const retry = createDeferred<GameThrowsResponse>();
    getGameThrowsResponse
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValueOnce(retry.promise);
    renderGamePage();

    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect(settingsButton().hasAttribute("disabled")).toBe(true);
    await act(async () => {
      retry.resolve(buildGame({ alice: 301, bob: 301 }));
      await retry.promise;
    });
    expect(settingsButton().hasAttribute("disabled")).toBe(false);
  });

  it("disables Settings after a miss, before and after the server confirms it", async () => {
    const miss = createDeferred<ThrowAckResponse>();
    recordThrowResponse.mockReturnValueOnce(miss.promise);
    await openGame(buildGame({ alice: 301, bob: 301 }));
    expect(settingsButton().hasAttribute("disabled")).toBe(false);

    tap("0");
    expect(settingsButton().hasAttribute("disabled")).toBe(true);

    await act(async () => {
      miss.resolve(buildThrowAck({ alice: 301, bob: 301 }));
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(screen.queryByText(/syncing/i)).toBeNull();
    expect(settingsButton().hasAttribute("disabled")).toBe(true);
  });

  it("lets the first throw be undone, a miss included, so Settings opens again", async () => {
    recordThrowResponse.mockResolvedValueOnce(buildThrowAck({ alice: 301, bob: 301 }));
    undoLastThrowResponse.mockResolvedValueOnce(buildUndoAck({ alice: 301, bob: 301 }));
    await openGame(buildGame({ alice: 301, bob: 301 }));

    tap("0");
    await waitFor(() => {
      expect(screen.queryByText(/syncing/i)).toBeNull();
    });
    expect(settingsButton().hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);

    tap("Undo");
    await waitFor(() => {
      expect(settingsButton().hasAttribute("disabled")).toBe(false);
    });
    expect(undoLastThrowMock).toHaveBeenCalledTimes(1);
  });

  it("disables Undo once the only throw of a loaded game is undone", async () => {
    undoLastThrowResponse.mockReturnValue(new Promise<UndoAckResponse>(() => {}));
    // The server lists the current round in both currentRoundThrows and roundHistory.
    const game = buildGame({ alice: 301, bob: 301 });
    const [alice] = game.players;

    if (alice === undefined) {
      throw new Error("Expected Alice");
    }

    const miss = { value: 0, isDouble: false, isTriple: false, isBust: false };
    alice.currentRoundThrows = [miss];
    alice.throwsInCurrentRound = 1;
    alice.roundHistory = [{ round: 1, throws: [miss] }];
    game.currentThrowCount = 1;
    await openGame(game);

    tap("Undo");

    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(undoLastThrowMock).toHaveBeenCalledTimes(1);
  });

  it("disables Settings after a bust the server has not confirmed yet", async () => {
    recordThrowResponse.mockReturnValue(new Promise<ThrowAckResponse>(() => {}));
    await openGame(buildGame({ alice: 10, bob: 301 }));
    expect(settingsButton().hasAttribute("disabled")).toBe(false);

    tap("20");

    expect(within(playerCard("Alice")).getByText("10")).toBeTruthy();
    expect(settingsButton().hasAttribute("disabled")).toBe(true);
  });

  it("disables Settings for a loaded game whose only round was a bust", async () => {
    const game = buildGame({ alice: 301, bob: 301 });
    const [alice] = game.players;

    if (alice === undefined) {
      throw new Error("Expected Alice");
    }

    alice.roundHistory = [
      { round: 1, throws: [{ value: 20, isDouble: false, isTriple: true, isBust: true }] },
    ];
    await openGame(game);

    expect(settingsButton().hasAttribute("disabled")).toBe(true);
  });

  it("enables Settings again once the server confirms the undo of the last throw", async () => {
    const undo = createDeferred<UndoAckResponse>();
    recordThrowResponse.mockResolvedValueOnce(buildThrowAck({ alice: 281, bob: 301 }));
    undoLastThrowResponse.mockReturnValueOnce(undo.promise);
    await openGame(buildGame({ alice: 301, bob: 301 }));

    tap("20");
    await waitFor(() => {
      expect(screen.queryByText(/syncing/i)).toBeNull();
    });

    tap("Undo");
    expect(within(playerCard("Alice")).getByText("301")).toBeTruthy();
    // The server still holds the throw until it answers the undo.
    expect(settingsButton().hasAttribute("disabled")).toBe(true);

    await act(async () => {
      undo.resolve(buildUndoAck({ alice: 301, bob: 301 }));
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(settingsButton().hasAttribute("disabled")).toBe(false);
  });

  it("shows a readable message when the server locked the out rule before this tablet saw a throw", async () => {
    updateGameSettingsResponse.mockRejectedValueOnce(
      new ApiError("Conflict", {
        status: 409,
        data: { error: "GAME_OUT_RULE_CHANGE_NOT_ALLOWED" },
      }),
    );
    await openGame(buildGame({ alice: 301, bob: 301 }));

    fireEvent.click(settingsButton());
    tap("Save");

    expect(
      await screen.findByText("The out rule cannot be changed once the game has a throw."),
    ).toBeTruthy();
    expect(screen.queryByText("GAME_OUT_RULE_CHANGE_NOT_ALLOWED")).toBeNull();
  });
});
