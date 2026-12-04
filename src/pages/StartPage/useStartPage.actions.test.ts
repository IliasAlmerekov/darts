// @vitest-environment jsdom
import type { NavigateFunction } from "react-router-dom";
import { FakeEventSource } from "@/test/FakeEventSource";

import { setSoundEnabled } from "@/shared/services/browser/soundPlayer";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@/shared/query/queryClient";
import { gameQueries } from "@/shared/query/game.queries";
import React from "react";
import { ApiError } from "@/shared/api";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import * as gameApi from "@/shared/api/game";
import * as roomApi from "@/shared/api/room";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { useStartPage } from "./useStartPage";
import { queryClient } from "@/shared/query/queryClient";
import {
  resetRoomStore,
  resetGameStore,
  resetPreCreateGameSettings,
  setInvitation,
  setPreCreateGameSettings,
} from "@/shared/store";
import {
  buildBackendPlayer,
  buildGameSettingsResponse,
  buildGameThrowsResponse,
} from "@/shared/types/game.test-support";

const getGameThrowsResponse = vi.fn<typeof gameApi.getGameThrows>();
const getGameSettingsResponse = vi.fn<typeof gameApi.getGameSettings>();
const startGameResponse = vi.fn<typeof gameApi.startGame>();
const createRoomResponse = vi.fn<typeof roomApi.createRoom>();
const getInvitationResponse = vi.fn<typeof roomApi.getInvitation>();
const updatePlayerOrderResponse = vi.fn<typeof roomApi.updatePlayerOrder>();
const leaveRoomResponse = vi.fn<typeof roomApi.leaveRoom>();
const addGuestPlayerResponse = vi.fn<typeof roomApi.addGuestPlayer>();
let getGameSettings: ReturnType<typeof vi.spyOn>;
let startGame: ReturnType<typeof vi.spyOn>;
let createRoom: ReturnType<typeof vi.spyOn>;
let leaveRoom: ReturnType<typeof vi.spyOn>;
let addGuestPlayer: ReturnType<typeof vi.spyOn>;
let navigateMock: ReturnType<typeof vi.spyOn>;
let revalidateMock: ReturnType<typeof vi.spyOn>;
let observedRouter: ReturnType<typeof createMemoryRouter>;
const loadStartRoute = vi.fn(() => null);

// ---------------------------------------------------------------------------
// FakeEventSource — browser API boundary stub
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// MockAudio — browser API boundary stub
// ---------------------------------------------------------------------------

const audioSources: Array<string> = [];

class MockAudio {
  volume = 1;
  currentTime = 0;
  readyState = 1;
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
  addEventListener = vi.fn();
  constructor(src = "") {
    audioSources.push(src);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (cause: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {
    throw new Error("Attempted to resolve promise before it was initialized");
  };

  let reject: (cause: unknown) => void = () => {
    throw new Error("Attempted to reject promise before it was initialized");
  };

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function makeWrapper(
  path: string,
  queryClient = createQueryClient(),
): ({ children }: { children: React.ReactNode }) => React.ReactElement {
  return function Wrapper({ children }: { children: React.ReactNode }): React.ReactElement {
    const [router] = React.useState(() => {
      const testRouter = createMemoryRouter(
        [
          { id: "start", path: "/start/:id?", element: children, loader: loadStartRoute },
          { path: "/game/:id", element: children },
        ],
        { initialEntries: [path], hydrationData: { loaderData: { start: null } } },
      );

      observedRouter = testRouter;
      navigateMock = vi.spyOn(testRouter, "navigate");
      revalidateMock = vi.spyOn(testRouter, "revalidate");

      return testRouter;
    });

    return React.createElement(
      QueryClientProvider,
      { client: queryClient },
      React.createElement(RouterProvider, { router }),
    );
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

interface NavigateHolder {
  go: NavigateFunction | null;
}

describe("useStartPage action guards", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    loadStartRoute.mockClear();
    getGameThrowsResponse.mockReset();
    getGameSettingsResponse.mockReset();
    startGameResponse.mockReset();
    createRoomResponse.mockReset();
    getInvitationResponse.mockReset();
    updatePlayerOrderResponse.mockReset();
    leaveRoomResponse.mockReset();
    addGuestPlayerResponse.mockReset();
    getGameSettings = vi.spyOn(gameApi, "getGameSettings");
    startGame = vi.spyOn(gameApi, "startGame");
    createRoom = vi.spyOn(roomApi, "createRoom");
    leaveRoom = vi.spyOn(roomApi, "leaveRoom");
    addGuestPlayer = vi.spyOn(roomApi, "addGuestPlayer");
    const fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);

    async function response<T>(action: () => Promise<T>): Promise<Response> {
      try {
        return createMockResponse({
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(await action()),
        });
      } catch (error) {
        if (error instanceof ApiError && error.status > 0) {
          return createMockResponse({
            status: error.status,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(error.data),
          });
        }

        throw error;
      }
    }

    let createdInvitation: Awaited<ReturnType<typeof roomApi.createRoom>> | undefined;
    fetchStub.respond("POST", "/api/room/create", () =>
      response(async () => {
        createdInvitation = await createRoomResponse();

        return { success: true, gameId: createdInvitation.gameId };
      }),
    );

    for (const id of [10, 11, 55]) {
      fetchStub.respond("GET", `/api/game/${id}`, () => response(() => getGameThrowsResponse(id)));
      fetchStub.respond("GET", `/api/game/${id}/settings`, () =>
        response(() => getGameSettingsResponse(id)),
      );
      fetchStub.respond("POST", `/api/game/${id}/start`, () =>
        response(async () => {
          await startGameResponse(id, {
            startScore: 501,
            doubleOut: false,
            tripleOut: false,
            round: 1,
            status: "started",
          });

          return buildGameThrowsResponse({ id });
        }),
      );
      fetchStub.respond("POST", `/api/invite/create/${id}`, () =>
        response(async () => ({
          success: true,
          ...(createdInvitation?.gameId === id
            ? createdInvitation
            : await getInvitationResponse(id)),
        })),
      );
      fetchStub.respond("POST", `/api/room/${id}/positions`, () =>
        response(async () => {
          await updatePlayerOrderResponse(id, []);

          return { success: true };
        }),
      );
      fetchStub.respond("POST", `/api/room/${id}/guest`, () =>
        response(async () => ({
          success: true,
          player: await addGuestPlayerResponse(id, { username: "" }),
        })),
      );
      fetchStub.respond("DELETE", `/api/room/${id}?playerId=2`, () =>
        response(async () => {
          await leaveRoomResponse(id, 2);

          return { success: true, message: "ok" };
        }),
      );
    }

    FakeEventSource.last = null;
    FakeEventSource.urls = [];
    sessionStorage.clear();
    resetRoomStore();
    resetGameStore();
    resetPreCreateGameSettings();
    queryClient.clear();
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal("Audio", MockAudio);
    audioSources.length = 0;
    setSoundEnabled(true);
    getGameThrowsResponse.mockResolvedValue(buildGameThrowsResponse());
    getInvitationResponse.mockResolvedValue({ gameId: 0, invitationLink: "" });
    updatePlayerOrderResponse.mockResolvedValue(undefined);
  });

  afterEach(() => {
    // Unmount before the store resets: a mounted page would re-render outside act().
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    resetRoomStore();
    resetGameStore();
  });

  it("should prevent duplicate startGame calls while first request is pending", async () => {
    setInvitation({ gameId: 10, invitationLink: "/invite/10" });
    getGameSettingsResponse.mockResolvedValueOnce(
      buildGameSettingsResponse({ startScore: 101, doubleOut: true }),
    );

    const pending = deferred<void>();
    startGameResponse.mockReturnValueOnce(pending.promise);

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/10"),
    });

    let firstCall = Promise.resolve();
    let secondCall = Promise.resolve();
    await act(async () => {
      firstCall = result.current.create.handleStartGame();
      secondCall = result.current.create.handleStartGame();
    });

    expect(getGameSettings).toHaveBeenCalledTimes(1);
    expect(startGame).toHaveBeenCalledTimes(1);
    expect(startGame).toHaveBeenCalledWith(10, {
      startScore: 101,
      doubleOut: true,
      tripleOut: false,
      round: 1,
      status: "started",
    });

    await act(async () => {
      pending.resolve();
      await firstCall;
      await secondCall;
    });

    expect(navigateMock).toHaveBeenCalledWith("/game/10", expect.anything());
    expect(observedRouter.state.location.pathname).toBe("/game/10");
  });

  it("should start with canonical room settings and clear stale game state before navigation", async () => {
    queryClient.setQueryData(gameQueries.tablet().queryKey, {
      game: null,
      lastFinishedGameId: null,
    });
    setInvitation({ gameId: 10, invitationLink: "/invite/10" });
    getGameSettingsResponse.mockResolvedValueOnce(buildGameSettingsResponse({ startScore: 101 }));
    startGameResponse.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/10"),
    });

    await act(async () => {
      await result.current.create.handleStartGame();
    });

    expect(startGame).toHaveBeenCalledWith(10, {
      startScore: 101,
      doubleOut: false,
      tripleOut: false,
      round: 1,
      status: "started",
    });
    expect(navigateMock).toHaveBeenCalledWith("/game/10", expect.anything());
    expect(observedRouter.state.location.pathname).toBe("/game/10");
    expect(queryClient.getQueryState(gameQueries.tablet().queryKey)?.isInvalidated).toBe(true);
  });

  it("should play the start sound only while game sound is on", async () => {
    setInvitation({ gameId: 10, invitationLink: "/invite/10" });
    getGameSettingsResponse.mockResolvedValue(buildGameSettingsResponse());
    startGameResponse.mockResolvedValue(undefined);

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/10"),
    });

    setSoundEnabled(false);
    await act(async () => {
      await result.current.create.handleStartGame();
    });
    expect(audioSources).toEqual([]);

    setSoundEnabled(true);
    await act(async () => {
      await result.current.create.handleStartGame();
    });
    expect(audioSources).toContain("/sounds/start-round-sound.mp3");
  });

  it("should prevent duplicate createRoom calls while first request is pending", async () => {
    setPreCreateGameSettings(buildGameSettingsResponse({ doubleOut: true }));
    const pending = deferred<{ gameId: number; invitationLink: string }>();
    createRoomResponse.mockReturnValueOnce(pending.promise);

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start"),
    });

    let firstCall = Promise.resolve();
    let secondCall = Promise.resolve();
    await act(async () => {
      firstCall = result.current.create.handleCreateRoom();
      secondCall = result.current.create.handleCreateRoom();
    });

    expect(createRoom).toHaveBeenCalledTimes(1);
    expect(createRoom).toHaveBeenCalledWith({
      startScore: 501,
      doubleOut: true,
      tripleOut: false,
    });

    await act(async () => {
      pending.resolve({ gameId: 55, invitationLink: "/invite/55" });
      await firstCall;
      await secondCall;
    });

    expect(result.current.invitation).toEqual({
      gameId: 55,
      invitationLink: "/invite/55",
    });
    vi.mocked(gameApi.getGameSettings).mockClear();
    await expect(queryClient.query(gameQueries.settings(55))).resolves.toMatchObject({
      startScore: 501,
      doubleOut: true,
      tripleOut: false,
    });
    expect(getGameSettings).not.toHaveBeenCalled();
    expect(navigateMock).toHaveBeenCalledWith("/start/55", expect.anything());
    expect(observedRouter.state.location.pathname).toBe("/start/55");
  });

  it("should make routes read the tablet game again after a room is created", async () => {
    const client = createQueryClient();
    client.setQueryData(gameQueries.tablet().queryKey, { game: null, lastFinishedGameId: 54 });
    createRoomResponse.mockResolvedValueOnce({ gameId: 55, invitationLink: "/invite/55" });

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start", client),
    });

    await act(async () => {
      await result.current.create.handleCreateRoom();
    });

    expect(client.getQueryState(gameQueries.tablet().queryKey)?.isInvalidated).toBe(true);
  });

  it("should show username taken suggestions when guest nickname already exists in current game", async () => {
    setInvitation({ gameId: 10, invitationLink: "/invite/10" });
    addGuestPlayerResponse.mockRejectedValueOnce(
      new ApiError("Request failed", {
        status: 409,
        data: {
          success: false,
          error: "USERNAME_TAKEN",
          message: "Username already taken in this game.",
          suggestions: ["Alex2", "Alex3"],
        },
      }),
    );

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/10"),
    });

    await act(async () => {
      result.current.guest.openGuestOverlay();
      result.current.guest.setGuestUsername("Alex");
    });

    await act(async () => {
      await result.current.guest.handleAddGuest();
    });

    expect(addGuestPlayer).toHaveBeenCalledWith(10, { username: "Alex" });
    expect(result.current.guest.guestError).toBe("Username already taken in this game.");
    expect(result.current.guest.guestSuggestions).toEqual(["Alex2", "Alex3"]);
    expect(result.current.guest.isGuestOverlayOpen).toBe(true);
  });

  it("should fall back to a generic guest error when the 409 payload shape is invalid", async () => {
    setInvitation({ gameId: 10, invitationLink: "/invite/10" });
    addGuestPlayerResponse.mockRejectedValueOnce(
      new ApiError("Request failed", {
        status: 409,
        data: {
          success: false,
          error: "USERNAME_TAKEN",
          suggestions: ["Alex2", 3],
        },
      }),
    );

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/10"),
    });

    await act(async () => {
      result.current.guest.openGuestOverlay();
      result.current.guest.setGuestUsername("Alex");
    });

    await act(async () => {
      await result.current.guest.handleAddGuest();
    });

    expect(result.current.guest.guestError).toBe("Could not add guest. Please try again.");
    expect(result.current.guest.guestSuggestions).toEqual([]);
  });

  it("should prevent duplicate addGuest calls while first request is pending", async () => {
    setInvitation({ gameId: 10, invitationLink: "/invite/10" });

    const pending = deferred<Awaited<ReturnType<typeof roomApi.addGuestPlayer>>>();
    addGuestPlayerResponse.mockReturnValueOnce(pending.promise);

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/10"),
    });

    await act(async () => {
      result.current.guest.openGuestOverlay();
      result.current.guest.setGuestUsername("Alex");
    });

    let firstCall = Promise.resolve();
    let secondCall = Promise.resolve();
    await act(async () => {
      firstCall = result.current.guest.handleAddGuest();
      secondCall = result.current.guest.handleAddGuest();
    });

    expect(addGuestPlayer).toHaveBeenCalledTimes(1);
    expect(addGuestPlayer).toHaveBeenCalledWith(10, { username: "Alex" });

    await act(async () => {
      pending.resolve({ id: 1, name: "Alex", position: null, isGuest: true });
      await firstCall;
      await secondCall;
    });
  });

  it("should close guest overlay after successful guest creation", async () => {
    setInvitation({ gameId: 10, invitationLink: "/invite/10" });
    addGuestPlayerResponse.mockResolvedValueOnce({
      id: 1,
      name: "Alex",
      position: null,
      isGuest: true,
    });

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/10"),
    });

    await act(async () => {
      result.current.guest.openGuestOverlay();
      result.current.guest.setGuestUsername("Alex");
    });

    await act(async () => {
      await result.current.guest.handleAddGuest();
    });

    expect(addGuestPlayer).toHaveBeenCalledWith(10, { username: "Alex" });
    expect(result.current.guest.isGuestOverlayOpen).toBe(false);
    expect(result.current.guest.guestUsername).toBe("");
    expect(result.current.guest.guestError).toBeNull();
  });

  it("should block guest creation when lobby is full", async () => {
    setInvitation({ gameId: 10, invitationLink: "/invite/10" });
    getGameThrowsResponse.mockResolvedValueOnce(
      buildGameThrowsResponse({
        id: 10,
        players: Array.from({ length: 10 }, (_, i) =>
          buildBackendPlayer({
            id: i + 1,
            name: `Player ${i + 1}`,
            isActive: i === 0,
            position: i,
          }),
        ),
      }),
    );

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/10"),
    });

    await waitFor(() => {
      expect(result.current.roster.count).toBe(10);
    });

    await act(async () => {
      result.current.guest.openGuestOverlay();
      result.current.guest.setGuestUsername("Alex");
      await result.current.guest.handleAddGuest();
    });

    expect(addGuestPlayer).not.toHaveBeenCalled();
    expect(result.current.guest.guestError).toBe(
      "The lobby is full. Remove a player to add another.",
    );
  });

  it("should validate guest username requires at least 3 letters before api call", async () => {
    setInvitation({ gameId: 10, invitationLink: "/invite/10" });

    const { result } = renderHook(() => useStartPage(), {
      wrapper: makeWrapper("/start/10"),
    });

    await act(async () => {
      result.current.guest.openGuestOverlay();
      result.current.guest.setGuestUsername("A1-");
    });

    await act(async () => {
      await result.current.guest.handleAddGuest();
    });

    expect(addGuestPlayer).not.toHaveBeenCalled();
    expect(result.current.guest.guestError).toBe("Username must contain at least 3 letters.");
  });

  it("should not remove a seat while the route has no game", async () => {
    const { result } = renderHook(() => useStartPage(), { wrapper: makeWrapper("/start") });

    await act(async () => {
      await result.current.roster.remove(2);
    });

    expect(leaveRoom).not.toHaveBeenCalled();
    expect(result.current.pageError).toBeNull();
  });

  describe("seat conflicts", () => {
    let warnSpy: MockInstance<typeof clientLogger.warn>;

    beforeEach(() => {
      warnSpy = vi.spyOn(clientLogger, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
      warnSpy.mockRestore();
    });

    const SEATS_MESSAGE = "This game has already started. The lobby can no longer be changed.";

    function seatsNotEditable(): ApiError {
      return new ApiError("Conflict", {
        status: 409,
        data: {
          success: false,
          error: "GAME_SEATS_NOT_EDITABLE",
          message: "Seats can only change in the lobby.",
        },
      });
    }

    it("should show a readable message and reload when add guest hits GAME_SEATS_NOT_EDITABLE", async () => {
      setInvitation({ gameId: 10, invitationLink: "/invite/10" });
      addGuestPlayerResponse.mockRejectedValueOnce(seatsNotEditable());
      const { result } = renderHook(() => useStartPage(), { wrapper: makeWrapper("/start/10") });

      await act(async () => {
        result.current.guest.openGuestOverlay();
        result.current.guest.setGuestUsername("Alex");
      });
      await act(async () => {
        await result.current.guest.handleAddGuest();
      });

      expect(result.current.guest.guestError).toBe(SEATS_MESSAGE);
      expect(result.current.guest.guestSuggestions).toEqual([]);
      expect(revalidateMock).toHaveBeenCalledTimes(1);
      expect(loadStartRoute).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        "room.guest.seats-not-editable",
        expect.objectContaining({ context: { gameId: 10 } }),
      );
    });

    it("should clear the page error and close the guest overlay when the route game id changes after a conflict", async () => {
      let routerNavigate: ReturnType<typeof useNavigate> | null = null;

      function NavigateProbe(): null {
        routerNavigate = useNavigate();

        return null;
      }

      const Wrapper = makeWrapper("/start/10");
      leaveRoomResponse.mockRejectedValueOnce(seatsNotEditable());
      addGuestPlayerResponse.mockRejectedValueOnce(seatsNotEditable());
      setInvitation({ gameId: 10, invitationLink: "/invite/10" });
      getGameThrowsResponse.mockResolvedValue(
        buildGameThrowsResponse({
          id: 10,
          players: [buildBackendPlayer({ id: 2, name: "Sam", isActive: true, position: 1 })],
        }),
      );

      const { result } = renderHook(() => useStartPage(), {
        wrapper: ({ children }) =>
          React.createElement(Wrapper, null, React.createElement(NavigateProbe), children),
      });

      await waitFor(() => {
        expect(result.current.roster.seats.some((p) => p.id === 2)).toBe(true);
      });
      await act(async () => {
        await result.current.roster.remove(2);
        result.current.guest.openGuestOverlay();
        result.current.guest.setGuestUsername("Alex");
      });
      await act(async () => {
        await result.current.guest.handleAddGuest();
      });
      expect(result.current.pageError).toBe(SEATS_MESSAGE);
      expect(result.current.guest.isGuestOverlayOpen).toBe(true);
      expect(result.current.guest.guestError).toBe(SEATS_MESSAGE);

      await act(async () => {
        void routerNavigate?.("/start");
      });

      expect(result.current.gameId).toBeNull();
      expect(result.current.pageError).toBeNull();
      expect(result.current.guest.isGuestOverlayOpen).toBe(false);
      expect(result.current.guest.guestError).toBeNull();
    });

    describe("answers that arrive after the route moved to another game", () => {
      async function renderOnGame10() {
        const nav: NavigateHolder = { go: null };

        function NavigateProbe(): null {
          nav.go = useNavigate();

          return null;
        }

        const Wrapper = makeWrapper("/start/10");
        setInvitation({ gameId: 10, invitationLink: "/invite/10" });
        getGameThrowsResponse.mockImplementation(async (id: number) =>
          buildGameThrowsResponse({
            id,
            players:
              id === 10
                ? [
                    buildBackendPlayer({ id: 1, name: "Ann", isActive: true, position: 0 }),
                    buildBackendPlayer({ id: 2, name: "Sam", isActive: true, position: 1 }),
                  ]
                : [
                    buildBackendPlayer({ id: 3, name: "Bob", isActive: true, position: 0 }),
                    buildBackendPlayer({ id: 4, name: "Cy", isActive: true, position: 1 }),
                  ],
          }),
        );

        const rendered = renderHook(() => useStartPage(), {
          wrapper: ({ children }) =>
            React.createElement(Wrapper, null, React.createElement(NavigateProbe), children),
        });

        await waitFor(() => {
          expect(rendered.result.current.roster.order).toEqual([1, 2]);
        });

        const moveTo = async (path: string): Promise<void> => {
          await act(async () => {
            void nav.go?.(path);
          });
        };

        return { ...rendered, moveTo };
      }

      it("should ignore a late GAME_SEATS_NOT_EDITABLE from add guest", async () => {
        const pending = deferred<never>();
        addGuestPlayerResponse.mockReturnValueOnce(pending.promise);
        const { result, moveTo } = await renderOnGame10();

        await act(async () => {
          result.current.guest.openGuestOverlay();
          result.current.guest.setGuestUsername("Alex");
        });
        let adding = Promise.resolve();
        await act(async () => {
          adding = result.current.guest.handleAddGuest();
        });
        await moveTo("/start/11");
        await act(async () => {
          result.current.guest.openGuestOverlay();
        });
        await act(async () => {
          pending.reject(seatsNotEditable());
          await adding;
        });

        expect(result.current.guest.guestError).toBeNull();
        expect(result.current.guest.isGuestOverlayOpen).toBe(true);
        expect(result.current.guest.isAddingGuest).toBe(false);
        expect(revalidateMock).not.toHaveBeenCalled();
      });

      it("should keep the overlay of the new game open when a stale add guest succeeds", async () => {
        const pending = deferred<Awaited<ReturnType<typeof roomApi.addGuestPlayer>>>();
        addGuestPlayerResponse.mockReturnValueOnce(pending.promise);
        const { result, moveTo } = await renderOnGame10();

        await act(async () => {
          result.current.guest.openGuestOverlay();
          result.current.guest.setGuestUsername("Alex");
        });
        let adding = Promise.resolve();
        await act(async () => {
          adding = result.current.guest.handleAddGuest();
        });
        await moveTo("/start/11");
        await act(async () => {
          result.current.guest.openGuestOverlay();
        });
        await act(async () => {
          pending.resolve({ id: 9, name: "Alex", position: null, isGuest: true });
          await adding;
        });

        expect(result.current.guest.isGuestOverlayOpen).toBe(true);
      });

      it("should log a stale add guest failure that is not a seat conflict or a full lobby", async () => {
        const pending = deferred<never>();
        addGuestPlayerResponse.mockReturnValueOnce(pending.promise);
        const { result, moveTo } = await renderOnGame10();

        await act(async () => {
          result.current.guest.openGuestOverlay();
          result.current.guest.setGuestUsername("Alex");
        });
        let adding = Promise.resolve();
        await act(async () => {
          adding = result.current.guest.handleAddGuest();
        });
        await moveTo("/start/11");

        const failure = new ApiError("Conflict", {
          status: 409,
          data: { success: false, error: "USERNAME_TAKEN", message: "Taken." },
        });

        await act(async () => {
          pending.reject(failure);
          await adding;
        });

        expect(result.current.guest.guestError).toBeNull();
        expect(warnSpy).toHaveBeenCalledWith("room.guest.stale-answer", {
          context: { gameId: 10 },
          error: expect.objectContaining({ status: failure.status, data: failure.data }),
        });
      });
    });

    it("should show the lobby full message and not reload when add guest hits GAME_ROOM_FULL", async () => {
      setInvitation({ gameId: 10, invitationLink: "/invite/10" });
      addGuestPlayerResponse.mockRejectedValueOnce(
        new ApiError("Conflict", {
          status: 409,
          data: { success: false, error: "GAME_ROOM_FULL", message: "Room is full." },
        }),
      );
      const { result } = renderHook(() => useStartPage(), { wrapper: makeWrapper("/start/10") });

      await act(async () => {
        result.current.guest.openGuestOverlay();
        result.current.guest.setGuestUsername("Alex");
      });
      await act(async () => {
        await result.current.guest.handleAddGuest();
      });

      expect(result.current.guest.guestError).toBe(
        "The lobby is full. Remove a player to add another.",
      );
      expect(revalidateMock).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        "room.guest.lobby-full",
        expect.objectContaining({ context: { gameId: 10 } }),
      );
    });

    it("should not reload after USERNAME_TAKEN", async () => {
      setInvitation({ gameId: 10, invitationLink: "/invite/10" });
      addGuestPlayerResponse.mockRejectedValueOnce(
        new ApiError("Conflict", {
          status: 409,
          data: {
            success: false,
            error: "USERNAME_TAKEN",
            message: "Username already taken in this game.",
            suggestions: ["Alex2"],
          },
        }),
      );
      const { result } = renderHook(() => useStartPage(), { wrapper: makeWrapper("/start/10") });

      await act(async () => {
        result.current.guest.openGuestOverlay();
        result.current.guest.setGuestUsername("Alex");
      });
      await act(async () => {
        await result.current.guest.handleAddGuest();
      });

      expect(result.current.guest.guestSuggestions).toEqual(["Alex2"]);
      expect(revalidateMock).not.toHaveBeenCalled();
    });
  });

  describe("room stream closed", () => {
    it("should revalidate the route when the room stream closes", () => {
      setInvitation({ gameId: 10, invitationLink: "/invite/10" });
      renderHook(() => useStartPage(), { wrapper: makeWrapper("/start/10") });

      act(() => {
        FakeEventSource.last?.fail(FakeEventSource.CLOSED);
      });

      expect(revalidateMock).toHaveBeenCalledTimes(1);
      expect(loadStartRoute).toHaveBeenCalledTimes(1);
    });

    it("should revalidate and open the same room stream again after the backoff delay", () => {
      vi.useFakeTimers();

      try {
        setInvitation({ gameId: 10, invitationLink: "/invite/10" });
        renderHook(() => useStartPage(), { wrapper: makeWrapper("/start/10") });

        act(() => {
          FakeEventSource.last?.fail(FakeEventSource.CLOSED);
        });

        expect(revalidateMock).toHaveBeenCalledTimes(1);
        expect(loadStartRoute).toHaveBeenCalledTimes(1);
        expect(FakeEventSource.urls).toEqual(["/api/room/10/stream"]);

        act(() => {
          vi.advanceTimersByTime(1000);
        });

        expect(FakeEventSource.urls).toEqual(["/api/room/10/stream", "/api/room/10/stream"]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("should not revalidate the route when the room stream fails while reconnecting", () => {
      setInvitation({ gameId: 10, invitationLink: "/invite/10" });
      renderHook(() => useStartPage(), { wrapper: makeWrapper("/start/10") });

      act(() => {
        FakeEventSource.last?.fail(FakeEventSource.CONNECTING);
      });

      expect(revalidateMock).not.toHaveBeenCalled();
    });
  });
});
