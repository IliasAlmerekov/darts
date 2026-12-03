// @vitest-environment jsdom

import { useLayoutEffect } from "react";
import * as v from "valibot";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  createMemoryRouter,
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
  useParams,
} from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/api";
import * as gameApi from "@/shared/api/game";
import * as soundPlayer from "@/shared/services/browser/soundPlayer";
import { createFetchStub } from "@/test/fetchStub";
import { settleQueries } from "@/test/settleQueries";
import { createMockResponse } from "@/shared/api/test-utils";
import { gameQueries } from "@/shared/query/game.queries";
import { queryClient } from "@/shared/query/queryClient";
import { tabletGameLoader } from "@/shared/query/tabletGameLoader";
import {
  $currentGameId,
  $gameData,
  $preCreateGameSettings,
  setPreCreateGameSettings,
  acceptGameSettings,
  resetGameStore,
  resetRoomStore,
  setCurrentGameId,
  acceptGame,
} from "@/shared/store";
import type { GameSettingsResponse, GameThrowsResponse } from "@/shared/api/game";
import SettingsPage from ".";
import { UniversalSkeleton } from "@/shared/ui/skeletons";

const getGameSettingsResponse = vi.fn<typeof gameApi.getGameSettings>();
const saveGameSettingsResponse = vi.fn<typeof gameApi.saveGameSettings>();
const getTabletGameResponse = vi.fn<typeof gameApi.getTabletGame>();
let getGameSettingsMock: ReturnType<typeof vi.spyOn>;
let saveGameSettingsMock: ReturnType<typeof vi.spyOn>;

function createGameResponse(): GameThrowsResponse {
  return {
    type: "full-state",
    id: 42,
    status: "lobby",
    currentRound: 1,
    activePlayerId: 1,
    currentThrowCount: 0,
    winnerId: null,
    players: [],
    settings: {
      startScore: 301,
      doubleOut: false,
      tripleOut: false,
    },
  };
}

function createSettingsResponse(
  overrides: Partial<GameSettingsResponse> = {},
): GameSettingsResponse {
  return {
    gameId: 1,
    status: "lobby",
    startScore: 301,
    doubleOut: false,
    tripleOut: false,
    ...overrides,
  };
}

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (cause: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
  let resolvePromise: (value: T) => void = () => {};
  let rejectPromise: (cause: unknown) => void = () => {};

  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  return {
    promise,
    resolve: resolvePromise,
    reject: rejectPromise,
  };
}

let testQueryClient: QueryClient;

const GAME_ONE_SETTINGS = createSettingsResponse({ gameId: 1, startScore: 301 });
const GAME_TWO_SETTINGS = createSettingsResponse({ gameId: 2, startScore: 401, doubleOut: true });

const SETTINGS_SAVE_CASES = [
  {
    setting: "Game Mode",
    gameOneClick: "Triple-out",
    gameOneResponse: createSettingsResponse({ gameId: 1, startScore: 301, tripleOut: true }),
    gameTwoSelected: "Double-out",
    gameTwoClick: "Single-out",
    gameTwoPayload: { doubleOut: false, tripleOut: false },
  },
  {
    setting: "Points",
    gameOneClick: "501",
    gameOneResponse: createSettingsResponse({ gameId: 1, startScore: 501 }),
    gameTwoSelected: "401",
    gameTwoClick: "101",
    gameTwoPayload: { startScore: 101, doubleOut: true, tripleOut: false },
  },
] as const;

const PENDING_SAVE_CASES = [
  {
    setting: "Game Mode",
    click: "Double-out",
    otherSetting: "Points",
    otherOption: "501",
    response: createSettingsResponse({ gameId: 42, doubleOut: true }),
  },
  {
    setting: "Points",
    click: "501",
    otherSetting: "Game Mode",
    otherOption: "Double-out",
    response: createSettingsResponse({ gameId: 42, startScore: 501 }),
  },
] as const;

function isPressed(name: string): boolean {
  return screen.getByRole("button", { name }).getAttribute("aria-pressed") === "true";
}

// The Game Mode and Points buttons carry aria-pressed; Retry does not.
/** Game setting options. The Sound group is a device setting and never waits for the game. */
function getOptionButtons(): HTMLElement[] {
  const soundGroup = screen.queryByRole("heading", { name: "Sound" })?.closest("section");

  return screen
    .getAllByRole("button")
    .filter(
      (button) => button.getAttribute("aria-pressed") !== null && !soundGroup?.contains(button),
    );
}

function expectOptionsEnabled(): void {
  for (const button of getOptionButtons()) {
    expect(button.getAttribute("disabled")).toBeNull();
  }
}

// Game 1 is read from the server; game 2 is the game in the store and in the cache.
async function startSaveOnGameOneThenMoveToGameTwo(gameOneClick: string): Promise<{
  pendingSave: Deferred<GameSettingsResponse>;
  router: ReturnType<typeof createMemoryRouter>;
}> {
  const pendingSave = createDeferred<GameSettingsResponse>();
  saveGameSettingsResponse.mockImplementationOnce(() => pendingSave.promise);
  getGameSettingsResponse.mockResolvedValue(GAME_ONE_SETTINGS);
  acceptGame({ ...createGameResponse(), id: 2, settings: GAME_TWO_SETTINGS });
  testQueryClient.setQueryData(gameQueries.settings(2).queryKey, GAME_TWO_SETTINGS);
  const router = renderSettingsRouter("/settings/1");
  await waitFor(() => {
    expect(isPressed("301")).toBe(true);
  });

  fireEvent.click(screen.getByRole("button", { name: gameOneClick }));
  expect(saveGameSettingsMock).toHaveBeenCalledWith(expect.anything(), 1);
  await act(async () => {
    await router.navigate("/settings/2");
  });
  await waitFor(() => {
    expect(isPressed("401")).toBe(true);
  });

  return { pendingSave, router };
}

function expectGameTwoUnchanged(gameTwoSelected: string): void {
  expect(isPressed(gameTwoSelected)).toBe(true);
  expect(testQueryClient.getQueryData(gameQueries.settings(2).queryKey)).toEqual(GAME_TWO_SETTINGS);
  expect($gameData.get()).toEqual(expect.objectContaining({ id: 2, settings: GAME_TWO_SETTINGS }));
  expect(screen.queryByRole("alert")).toBeNull();
}

function renderSettingsPage(initialEntry: string): ReturnType<typeof render> {
  return render(
    <QueryClientProvider client={testQueryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/:id" element={<SettingsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderSettingsRouter(initialEntry: string): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter([{ path: "/settings/:id", element: <SettingsPage /> }], {
    initialEntries: [initialEntry],
  });

  render(
    <QueryClientProvider client={testQueryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return router;
}

// The route of App.tsx: the loader follows the tablet game. It reads through the app's client.
function renderTabletSettingsRouter(initialEntry: string): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter(
    [
      {
        path: "/settings/:id?",
        element: <SettingsPage />,
        hydrateFallbackElement: <UniversalSkeleton />,
        loader: tabletGameLoader("settings"),
      },
    ],
    { initialEntries: [initialEntry] },
  );

  render(
    <QueryClientProvider client={testQueryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return router;
}

describe("SettingsPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    getGameSettingsResponse.mockReset();
    saveGameSettingsResponse.mockReset();
    getTabletGameResponse.mockReset();
    soundPlayer.setSoundEnabled(true);
    getGameSettingsMock = vi.spyOn(gameApi, "getGameSettings");
    saveGameSettingsMock = vi.spyOn(gameApi, "saveGameSettings");
    const fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);

    async function response<T>(action: () => Promise<T>): Promise<Response> {
      try {
        return createMockResponse({
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(await action()),
        });
      } catch (error) {
        if (error instanceof ApiError) {
          return createMockResponse({
            status: error.status,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(error.data),
          });
        }

        throw error;
      }
    }

    for (const id of [1, 2, 42, 99]) {
      fetchStub.respond("GET", `/api/game/${id}/settings`, () =>
        response(() => getGameSettingsResponse(id)),
      );
      fetchStub.respond("PATCH", `/api/game/${id}/settings`, () =>
        response(() => saveGameSettingsResponse({}, id)),
      );
    }

    fetchStub.respond("GET", "/api/tablet/game", () => response(() => getTabletGameResponse()));
    queryClient.clear();
    testQueryClient = queryClient;
    resetGameStore();
    resetRoomStore();
    setPreCreateGameSettings({
      startScore: 301,
      doubleOut: false,
      tripleOut: false,
    });

    getGameSettingsResponse.mockResolvedValue(createSettingsResponse());
    saveGameSettingsResponse.mockImplementation(() => new Promise(() => {}));
  });

  it("should hydrate from the active game in store without fetching settings again", async () => {
    setCurrentGameId(42);
    acceptGame({
      ...createGameResponse(),
      id: 42,
      settings: {
        startScore: 401,
        doubleOut: true,
        tripleOut: false,
      },
    });

    renderSettingsPage("/settings/42");
    await settleQueries(testQueryClient);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Double-out" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
      expect(screen.getByRole("button", { name: "401" }).getAttribute("aria-pressed")).toBe("true");
    });

    expect(getGameSettingsMock).not.toHaveBeenCalled();
  });

  it("fetches settings once when the store has the game but its query was removed", async () => {
    acceptGame({ ...createGameResponse(), id: 42 });
    queryClient.removeQueries({ queryKey: gameQueries.settings(42).queryKey });
    getGameSettingsResponse.mockResolvedValueOnce(createSettingsResponse({ startScore: 401 }));

    renderSettingsPage("/settings/42");

    await waitFor(() => expect(isPressed("401")).toBe(true));
    expect(getGameSettingsMock).toHaveBeenCalledTimes(1);
  });

  it("should fetch canonical settings on direct route access when the game is not in the store", async () => {
    getGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({
        startScore: 501,
        doubleOut: false,
        tripleOut: true,
      }),
    );

    renderSettingsPage("/settings/42");

    await waitFor(() => {
      expect(getGameSettingsMock).toHaveBeenCalledWith(42, expect.any(AbortSignal));
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Triple-out" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
      expect(screen.getByRole("button", { name: "501" }).getAttribute("aria-pressed")).toBe("true");
    });
  });

  it("should not preselect fallback defaults while route settings are loading", async () => {
    const pendingLoad = createDeferred<GameSettingsResponse>();
    getGameSettingsResponse.mockImplementationOnce(() => pendingLoad.promise);

    renderSettingsPage("/settings/42");

    const singleOutButton = screen.getByRole("button", { name: "Single-out" });
    const pointsButton = screen.getByRole("button", { name: "301" });

    expect(singleOutButton.getAttribute("aria-pressed")).toBe("false");
    expect(pointsButton.getAttribute("aria-pressed")).toBe("false");
    expect(singleOutButton.getAttribute("disabled")).not.toBeNull();
    expect(pointsButton.getAttribute("disabled")).not.toBeNull();

    fireEvent.click(pointsButton);

    expect(saveGameSettingsMock).not.toHaveBeenCalled();

    pendingLoad.resolve(
      createSettingsResponse({
        startScore: 101,
        doubleOut: false,
        tripleOut: true,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Triple-out" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
      expect(screen.getByRole("button", { name: "101" }).getAttribute("aria-pressed")).toBe("true");
    });
  });

  it("shows cached route settings without a request", () => {
    acceptGameSettings(42, {
      startScore: 101,
      doubleOut: false,
      tripleOut: true,
    });
    renderSettingsPage("/settings/42");

    expect(screen.getByRole("button", { name: "Triple-out" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: "101" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "101" }).getAttribute("disabled")).toBeNull();

    expect(getGameSettingsMock).not.toHaveBeenCalled();
  });

  it("should update the pre-create draft from /settings when there is no active gameId", async () => {
    renderSettingsPage("/settings");

    fireEvent.click(screen.getByRole("button", { name: "Double-out" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Double-out" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
      expect($preCreateGameSettings.get()).toEqual({
        startScore: 301,
        doubleOut: true,
        tripleOut: false,
      });
    });

    expect(saveGameSettingsMock).not.toHaveBeenCalled();
    expect(getGameSettingsMock).not.toHaveBeenCalled();
  });

  it("should use the standalone pre-create draft on /settings even when store has currentGameId", async () => {
    setCurrentGameId(42);
    setPreCreateGameSettings({
      startScore: 401,
      doubleOut: false,
      tripleOut: true,
    });

    renderSettingsPage("/settings");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Triple-out" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
      expect(screen.getByRole("button", { name: "401" }).getAttribute("aria-pressed")).toBe("true");
    });

    expect(saveGameSettingsMock).not.toHaveBeenCalled();
    expect(getGameSettingsMock).not.toHaveBeenCalled();
  });

  // Issue #203: a game id typed into the Settings URL changed the page and the current game.
  it("should stay on the tablet game's settings when the URL id is changed by hand", async () => {
    queryClient.clear();
    setCurrentGameId(42);
    getTabletGameResponse.mockResolvedValue({
      game: { id: 42, status: "lobby" },
      lastFinishedGameId: 99,
    });
    getGameSettingsResponse.mockImplementation((gameId: number) =>
      Promise.resolve(createSettingsResponse({ gameId, startScore: gameId === 42 ? 401 : 501 })),
    );
    const router = renderTabletSettingsRouter("/settings/42");
    await waitFor(() => {
      expect(isPressed("401")).toBe(true);
    });

    await act(async () => {
      await router.navigate("/settings/99");
    });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/42");
    });
    expect(isPressed("401")).toBe(true);
    expect(getGameSettingsMock).not.toHaveBeenCalledWith(99, expect.anything());
    expect($currentGameId.get()).toBe(42);
  });

  it("should save settings for the tablet game even when another page left a different game in the store", async () => {
    queryClient.clear();
    getTabletGameResponse.mockResolvedValue({
      game: { id: 42, status: "lobby" },
      lastFinishedGameId: null,
    });
    acceptGame({
      ...createGameResponse(),
      id: 99,
      settings: {
        startScore: 501,
        doubleOut: true,
        tripleOut: false,
      },
    });
    getGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({
        gameId: 42,
        startScore: 401,
        doubleOut: false,
        tripleOut: true,
      }),
    );
    saveGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({ gameId: 42, startScore: 401, doubleOut: true }),
    );

    renderTabletSettingsRouter("/settings/99");

    await waitFor(() => {
      expect(isPressed("Triple-out")).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "Double-out" }));

    await waitFor(() => {
      expect(saveGameSettingsMock).toHaveBeenCalledWith({ doubleOut: true, tripleOut: false }, 42);
      expect(isPressed("Double-out")).toBe(true);
    });
    expect(saveGameSettingsMock).not.toHaveBeenCalledWith(expect.anything(), 99);
    expect($gameData.get()).toEqual(
      expect.objectContaining({
        id: 99,
        settings: { startScore: 501, doubleOut: true, tripleOut: false },
      }),
    );
  });

  it("should not send startScore when changing only the game mode for an existing game", async () => {
    getGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({
        startScore: 501,
        doubleOut: false,
        tripleOut: true,
      }),
    );
    saveGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({
        gameId: 42,
        startScore: 501,
        doubleOut: true,
        tripleOut: false,
      }),
    );

    renderSettingsPage("/settings/42");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Triple-out" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Double-out" }));

    await waitFor(() => {
      expect(saveGameSettingsMock).toHaveBeenCalledWith(
        {
          doubleOut: true,
          tripleOut: false,
        },
        42,
      );
    });
  });

  it("should send the selected points when changing points for an existing game", async () => {
    getGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({
        startScore: 301,
        doubleOut: true,
        tripleOut: false,
      }),
    );
    saveGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({
        gameId: 42,
        startScore: 501,
        doubleOut: true,
        tripleOut: false,
      }),
    );

    renderSettingsPage("/settings/42");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Double-out" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "501" }));

    await waitFor(() => {
      expect(saveGameSettingsMock).toHaveBeenCalledWith(
        {
          startScore: 501,
          doubleOut: true,
          tripleOut: false,
        },
        42,
      );
    });
  });

  it("should show an explicit inline error when the server forbids changing points for an existing game", async () => {
    getGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({
        startScore: 301,
        doubleOut: true,
        tripleOut: false,
      }),
    );
    saveGameSettingsResponse.mockRejectedValueOnce(
      new ApiError("Conflict", {
        status: 409,
        data: { error: "GAME_START_SCORE_CHANGE_NOT_ALLOWED" },
      }),
    );

    renderSettingsPage("/settings/42");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Double-out" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "501" }));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain("Could not update settings");
      expect(alert.textContent).toContain(
        "The start score cannot be changed for an existing game.",
      );
      expect(screen.getByRole("button", { name: "301" }).getAttribute("aria-pressed")).toBe("true");
    });
  });

  it("should abort an in-flight route settings load on unmount so it cannot overwrite shared game state later", async () => {
    const pendingLoad = createDeferred<GameSettingsResponse>();
    getGameSettingsResponse.mockImplementation(() => pendingLoad.promise);

    const { unmount } = renderSettingsPage("/settings/42");

    await waitFor(() => {
      expect(getGameSettingsMock).toHaveBeenCalledWith(42, expect.any(AbortSignal));
    });

    const loadSignal = v.parse(v.instance(AbortSignal), getGameSettingsMock.mock.calls[0]?.[1]);

    expect(loadSignal.aborted).toBe(false);

    unmount();

    expect(loadSignal.aborted).toBe(true);

    await act(async () => {
      pendingLoad.resolve(createSettingsResponse());
      await pendingLoad.promise;
    });

    expect($gameData.get()).toBeNull();
  });

  it("should show route game B's settings when game A's response arrives after B's", async () => {
    const gameA = createDeferred<GameSettingsResponse>();
    const gameB = createDeferred<GameSettingsResponse>();
    getGameSettingsResponse.mockImplementation((gameId: number) =>
      gameId === 1 ? gameA.promise : gameB.promise,
    );
    const router = renderSettingsRouter("/settings/1");
    await waitFor(() => {
      expect(getGameSettingsMock).toHaveBeenCalledWith(1, expect.any(AbortSignal));
    });

    await act(async () => {
      await router.navigate("/settings/2");
    });
    await act(async () => {
      gameB.resolve(createSettingsResponse({ startScore: 401, doubleOut: true }));
      await gameB.promise;
    });
    await act(async () => {
      gameA.resolve(createSettingsResponse({ startScore: 101, tripleOut: true }));
      await gameA.promise;
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Double-out" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
    });
    expect(screen.getByRole("button", { name: "401" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Triple-out" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("should replace the cached settings of the route game with the save response", async () => {
    getGameSettingsResponse.mockResolvedValueOnce(createSettingsResponse({ startScore: 301 }));
    saveGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({ startScore: 501, tripleOut: true }),
    );

    renderSettingsPage("/settings/42");
    await waitFor(() => {
      expect(testQueryClient.getQueryData(gameQueries.settings(42).queryKey)).toEqual(
        createSettingsResponse({ startScore: 301 }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "501" }));

    await waitFor(() => {
      expect(testQueryClient.getQueryData(gameQueries.settings(42).queryKey)).toEqual(
        createSettingsResponse({ startScore: 501, tripleOut: true }),
      );
    });
    expect(screen.getByRole("button", { name: "Triple-out" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("should keep the save response when a settings read that started earlier resolves later", async () => {
    acceptGameSettings(42, createSettingsResponse({ startScore: 301 }));
    const pendingLoad = createDeferred<GameSettingsResponse>();
    getGameSettingsResponse.mockImplementationOnce(() => pendingLoad.promise);
    saveGameSettingsResponse.mockResolvedValueOnce(createSettingsResponse({ startScore: 501 }));

    renderSettingsPage("/settings/42");
    void testQueryClient.refetchQueries({ queryKey: gameQueries.settings(42).queryKey });
    await waitFor(() => {
      expect(getGameSettingsMock).toHaveBeenCalledWith(42, expect.any(AbortSignal));
    });
    fireEvent.click(screen.getByRole("button", { name: "501" }));
    await waitFor(() => {
      expect(testQueryClient.getQueryData(gameQueries.settings(42).queryKey)).toEqual(
        createSettingsResponse({ startScore: 501 }),
      );
    });

    await act(async () => {
      pendingLoad.resolve(createSettingsResponse({ startScore: 301 }));
      await pendingLoad.promise;
    });

    expect(testQueryClient.getQueryData(gameQueries.settings(42).queryKey)).toEqual(
      createSettingsResponse({ startScore: 501 }),
    );
    expect(screen.getByRole("button", { name: "501" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("should keep a save for game A under game A when the route moves to game B before it resolves", async () => {
    const pendingSave = createDeferred<GameSettingsResponse>();
    saveGameSettingsResponse.mockImplementationOnce(() => pendingSave.promise);
    getGameSettingsResponse.mockImplementation((gameId: number) =>
      Promise.resolve(createSettingsResponse({ startScore: gameId === 1 ? 301 : 401 })),
    );
    const router = renderSettingsRouter("/settings/1");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "301" }).getAttribute("aria-pressed")).toBe("true");
    });

    fireEvent.click(screen.getByRole("button", { name: "501" }));
    await act(async () => {
      await router.navigate("/settings/2");
    });
    await act(async () => {
      pendingSave.resolve(createSettingsResponse({ startScore: 501 }));
      await pendingSave.promise;
    });

    expect(testQueryClient.getQueryData(gameQueries.settings(1).queryKey)).toEqual(
      createSettingsResponse({ startScore: 501 }),
    );
    await waitFor(() => {
      expect(testQueryClient.getQueryData(gameQueries.settings(2).queryKey)).toEqual(
        createSettingsResponse({ startScore: 401 }),
      );
    });
    expect(screen.getByRole("button", { name: "401" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("should not send game 1's game mode in a points save for game 2 made right after the route commit", async () => {
    getGameSettingsResponse.mockResolvedValue(
      createSettingsResponse({ gameId: 1, tripleOut: true }),
    );
    acceptGame({ ...createGameResponse(), id: 2, settings: GAME_TWO_SETTINGS });
    testQueryClient.setQueryData(gameQueries.settings(2).queryKey, GAME_TWO_SETTINGS);

    // Its layout effect runs after the page's and before the passive effects that hydrate game 2.
    function ClickPointsOnGameTwoCommit(): null {
      const { id } = useParams<{ id: string }>();
      useLayoutEffect(() => {
        if (id === "2") {
          screen.getByRole("button", { name: "101" }).click();
        }
      }, [id]);

      return null;
    }

    const router = createMemoryRouter(
      [
        {
          path: "/settings/:id",
          element: (
            <>
              <SettingsPage />
              <ClickPointsOnGameTwoCommit />
            </>
          ),
        },
      ],
      { initialEntries: ["/settings/1"] },
    );

    render(
      <QueryClientProvider client={testQueryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(isPressed("Triple-out")).toBe(true);
    });

    await act(async () => {
      await router.navigate("/settings/2");
    });

    expect(saveGameSettingsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ tripleOut: true }),
      2,
    );
    expect(isPressed("Double-out")).toBe(true);
  });

  it("should show a load error with Retry when the first settings read fails, then show the saved values after a successful retry", async () => {
    getGameSettingsResponse.mockRejectedValueOnce(new Error("Network down"));

    renderSettingsPage("/settings/42");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Could not load settings");
    expect(alert.textContent).not.toContain("Could not update settings");
    const optionButtons = getOptionButtons();
    expect(optionButtons).toHaveLength(8);

    for (const button of optionButtons) {
      expect(button.getAttribute("aria-pressed")).toBe("false");
      expect(button.getAttribute("disabled")).not.toBeNull();
    }

    getGameSettingsResponse.mockResolvedValueOnce(
      createSettingsResponse({ startScore: 501, doubleOut: true }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(isPressed("501")).toBe(true);
    });
    expect(isPressed("Double-out")).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    expectOptionsEnabled();
  });

  it("should show no load error after the route moves from a failed game to a game with available settings", async () => {
    getGameSettingsResponse.mockImplementation((gameId: number) =>
      gameId === 1
        ? Promise.reject(new Error("Network down"))
        : Promise.resolve(createSettingsResponse({ gameId: 2, startScore: 401, doubleOut: true })),
    );
    const router = renderSettingsRouter("/settings/1");
    await screen.findByRole("alert");

    await act(async () => {
      await router.navigate("/settings/2");
    });

    await waitFor(() => {
      expect(isPressed("401")).toBe(true);
    });
    expect(isPressed("Double-out")).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    expectOptionsEnabled();
  });

  it("should show no load error after the route moves from a failed game to the game in the store", async () => {
    getGameSettingsResponse.mockRejectedValueOnce(new Error("Network down"));
    acceptGame({ ...createGameResponse(), id: 2, settings: GAME_TWO_SETTINGS });
    const router = renderSettingsRouter("/settings/1");
    await screen.findByRole("alert");

    await act(async () => {
      await router.navigate("/settings/2");
    });

    await waitFor(() => {
      expect(isPressed("401")).toBe(true);
    });
    expect(isPressed("Double-out")).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    expectOptionsEnabled();
    expect(getGameSettingsMock).not.toHaveBeenCalledWith(2, expect.anything());
  });

  it.each(PENDING_SAVE_CASES)(
    "should disable the $otherSetting buttons while a $setting save is pending, then enable every option",
    async ({ click, otherOption, response }) => {
      const pendingSave = createDeferred<GameSettingsResponse>();
      saveGameSettingsResponse.mockImplementationOnce(() => pendingSave.promise);
      renderSettingsPage("/settings/42");
      await waitFor(() => {
        expect(isPressed("301")).toBe(true);
      });

      fireEvent.click(screen.getByRole("button", { name: click }));

      expect(screen.getByRole("button", { name: otherOption }).getAttribute("disabled")).toBe("");

      await act(async () => {
        pendingSave.resolve(response);
        await pendingSave.promise;
      });

      expect(isPressed(click)).toBe(true);
      expectOptionsEnabled();
    },
  );

  describe.each(SETTINGS_SAVE_CASES)(
    "when a $setting save for game 1 settles after the route moved to game 2",
    ({ gameOneClick, gameOneResponse, gameTwoSelected, gameTwoClick, gameTwoPayload }) => {
      it("should leave game 2's screen, cache and game store unchanged when the save fails", async () => {
        const { pendingSave } = await startSaveOnGameOneThenMoveToGameTwo(gameOneClick);

        await act(async () => {
          pendingSave.reject(new Error("Network down"));
          await pendingSave.promise.catch(() => undefined);
        });

        expectGameTwoUnchanged(gameTwoSelected);
        expect(testQueryClient.getQueryData(gameQueries.settings(1).queryKey)).toEqual(
          GAME_ONE_SETTINGS,
        );
      });

      it("should store the response under game 1 and leave game 2's screen and cache unchanged", async () => {
        const { pendingSave } = await startSaveOnGameOneThenMoveToGameTwo(gameOneClick);

        await act(async () => {
          pendingSave.resolve(gameOneResponse);
          await pendingSave.promise;
        });

        expect(testQueryClient.getQueryData(gameQueries.settings(1).queryKey)).toEqual(
          gameOneResponse,
        );
        expectGameTwoUnchanged(gameTwoSelected);
      });

      it("should let game 2 save right away while game 1's save is pending", async () => {
        await startSaveOnGameOneThenMoveToGameTwo(gameOneClick);
        const gameTwoButton = screen.getByRole("button", { name: gameTwoClick });

        expect(gameTwoButton.getAttribute("disabled")).toBeNull();
        fireEvent.click(gameTwoButton);

        expect(saveGameSettingsMock).toHaveBeenLastCalledWith(gameTwoPayload, 2);
        expect(isPressed(gameTwoClick)).toBe(true);
      });

      it("should keep game 2's save locked when game 1's save settles first", async () => {
        const { pendingSave: pendingGameOneSave } =
          await startSaveOnGameOneThenMoveToGameTwo(gameOneClick);

        fireEvent.click(screen.getByRole("button", { name: gameTwoClick }));

        await act(async () => {
          pendingGameOneSave.resolve(gameOneResponse);
          await pendingGameOneSave.promise;
        });

        expect(screen.getByRole("button", { name: gameTwoClick }).getAttribute("disabled")).toBe(
          "",
        );
        expect(isPressed(gameTwoClick)).toBe(true);
      });

      it("should keep game 1 locked when the route returns to game 1 before its save settles", async () => {
        const { pendingSave, router } = await startSaveOnGameOneThenMoveToGameTwo(gameOneClick);

        await act(async () => {
          await router.navigate("/settings/1");
        });
        expect(screen.getByRole("button", { name: gameOneClick }).getAttribute("disabled")).toBe(
          "",
        );

        await act(async () => {
          pendingSave.reject(new Error("Network down"));
          await pendingSave.promise.catch(() => undefined);
        });

        expect(screen.getByRole("alert")).not.toBeNull();
        expect(isPressed("301")).toBe(true);
        expect(
          screen.getByRole("button", { name: gameOneClick }).getAttribute("disabled"),
        ).toBeNull();
      });
    },
  );

  describe("Sound", () => {
    it("should turn game sound off on this device and show Off as selected", () => {
      soundPlayer.setSoundEnabled(true);
      renderSettingsPage("/settings");
      const sound = screen.getByRole("heading", { name: "Sound" }).closest("section");

      if (sound === null) {
        throw new Error("Sound group missing");
      }

      const on = within(sound).getByRole("button", { name: "On" });
      const off = within(sound).getByRole("button", { name: "Off" });
      expect(on.getAttribute("aria-pressed")).toBe("true");

      fireEvent.click(off);

      expect(window.localStorage.getItem("darts.soundEnabled")).toBe("false");
      expect(soundPlayer.isSoundEnabled()).toBe(false);
      expect(off.getAttribute("aria-pressed")).toBe("true");
      expect(on.getAttribute("aria-pressed")).toBe("false");
    });

    it("should show Off when sound was turned off earlier", () => {
      soundPlayer.setSoundEnabled(false);
      renderSettingsPage("/settings");
      const sound = screen.getByRole("heading", { name: "Sound" }).closest("section");

      if (sound === null) {
        throw new Error("Sound group missing");
      }

      expect(within(sound).getByRole("button", { name: "Off" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
    });

    it("should show Off when another tab turns sound off while Settings is open", () => {
      soundPlayer.setSoundEnabled(true);
      renderSettingsPage("/settings");
      const sound = screen.getByRole("heading", { name: "Sound" }).closest("section");

      if (sound === null) {
        throw new Error("Sound group missing");
      }

      act(() => {
        window.dispatchEvent(
          new StorageEvent("storage", { key: "darts.soundEnabled", newValue: "false" }),
        );
      });

      expect(within(sound).getByRole("button", { name: "Off" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
    });
  });
});
