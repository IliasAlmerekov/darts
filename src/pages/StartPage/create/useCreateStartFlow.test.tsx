// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import * as gameApi from "@/shared/api/game";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { gameQueries } from "@/shared/query/game.queries";
import { queryClient } from "@/shared/query/queryClient";
import { setSoundEnabled } from "@/shared/services/browser/soundPlayer";
import {
  $currentGameId,
  $invitation,
  resetGameStore,
  resetPreCreateGameSettings,
  resetRoomStore,
  setPreCreateGameSettings,
} from "@/shared/store";
import {
  buildGameThrowsResponse,
  buildGameSettingsResponse,
} from "@/shared/types/game.test-support";
import { useCreateStartFlow } from "./useCreateStartFlow";

const navigate = vi.fn();
const setPageError = vi.fn();

function Providers({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function renderFlow({
  gameId = null,
  invitationGameId,
}: { gameId?: number | null; invitationGameId?: number } = {}) {
  const options: Parameters<typeof useCreateStartFlow>[0] = { gameId, navigate, setPageError };

  if (invitationGameId !== undefined) {
    options.invitationGameId = invitationGameId;
  }

  return renderHook(() => useCreateStartFlow(options), { wrapper: Providers });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

describe("useCreateStartFlow", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  beforeEach(() => {
    vi.resetAllMocks();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    fetchStub.respond("POST", "/api/invite/create/55", {
      body: { success: true, gameId: 55, invitationLink: "/invite/55" },
    });
    sessionStorage.clear();
    queryClient.clear();
    resetRoomStore();
    resetGameStore();
    resetPreCreateGameSettings();
    setSoundEnabled(false);
  });

  describe("create", () => {
    it("creates a room with the draft settings and opens its start route", async () => {
      setPreCreateGameSettings({ startScore: 301, doubleOut: true, tripleOut: false });
      queryClient.setQueryData(gameQueries.tablet().queryKey, {
        game: null,
        lastFinishedGameId: 54,
      });
      fetchStub.respond("POST", "/api/room/create", { body: { success: true, gameId: 55 } });
      const { result } = renderFlow();

      await act(async () => {
        await result.current.handleCreateRoom();
      });

      expect(
        fetchStub.requests.find((request) => request.path === "/api/room/create")?.init?.body,
      ).toBe(JSON.stringify({ startScore: 301, doubleOut: true, tripleOut: false }));
      expect(queryClient.getQueryData(gameQueries.settings(55).queryKey)).toMatchObject({
        startScore: 301,
        doubleOut: true,
        tripleOut: false,
      });
      expect($invitation.get()).toEqual({ gameId: 55, invitationLink: "/invite/55" });
      expect($currentGameId.get()).toBe(55);
      expect(queryClient.getQueryState(gameQueries.tablet().queryKey)?.isInvalidated).toBe(true);
      expect(navigate).toHaveBeenCalledWith("/start/55");
      expect(setPageError).toHaveBeenCalledWith(null);
      expect(result.current.creating).toBe(false);
    });

    it("shows a page error when the room cannot be created", async () => {
      fetchStub.respond("POST", "/api/room/create", () => Promise.reject(new Error("network")));
      const { result } = renderFlow();

      await act(async () => {
        await result.current.handleCreateRoom();
      });

      expect(setPageError).toHaveBeenLastCalledWith(
        "Network error. Please check your connection and try again.",
      );
      fetchStub.respond("POST", "/api/room/create", {
        status: 400,
        body: { error: "BAD_REQUEST" },
      });
      await act(async () => {
        await result.current.handleCreateRoom();
      });
      expect(setPageError).toHaveBeenLastCalledWith(
        "Could not create a new game. Please try again.",
      );
      expect(navigate).not.toHaveBeenCalled();
      expect($invitation.get()).toBeNull();
      expect(result.current.creating).toBe(false);
    });

    it("does not create a room while an invitation exists", async () => {
      const { result } = renderFlow({ invitationGameId: 10 });

      await act(async () => {
        await result.current.handleCreateRoom();
      });

      expect(fetchStub.requests).toHaveLength(0);
      expect(setPageError).not.toHaveBeenCalled();
    });

    it("does not create a second room while the first request is in flight", async () => {
      const pending = deferred<Response>();
      fetchStub.respond("POST", "/api/room/create", () => pending.promise);
      const { result } = renderFlow();

      let first = Promise.resolve();
      await act(async () => {
        first = result.current.handleCreateRoom();
        void result.current.handleCreateRoom();
      });
      expect(result.current.creating).toBe(true);
      await act(async () => {
        void result.current.handleCreateRoom();
      });

      expect(
        fetchStub.requests.filter((request) => request.path === "/api/room/create"),
      ).toHaveLength(1);
      await act(async () => {
        pending.resolve(
          createMockResponse({
            body: { success: true, gameId: 55 },
            headers: { "content-type": "application/json" },
          }),
        );
        await first;
      });
      expect(result.current.creating).toBe(false);
    });
  });

  describe("start", () => {
    it("starts the game with the room settings and opens the game route", async () => {
      fetchStub.respond("GET", "/api/game/10/settings", {
        body: buildGameSettingsResponse({ startScore: 101, doubleOut: true }),
      });
      fetchStub.respond("POST", "/api/game/10/start", {
        body: buildGameThrowsResponse({ id: 10 }),
      });
      const startGame = vi.spyOn(gameApi, "startGame");
      const { result } = renderFlow({ gameId: 10 });

      await act(async () => {
        await result.current.handleStartGame();
      });

      expect(fetchStub.requests.some((request) => request.path === "/api/game/10/settings")).toBe(
        true,
      );
      expect(
        fetchStub.requests.find((request) => request.path === "/api/game/10/start")?.init?.body,
      ).toBe(JSON.stringify({ startScore: 101, doubleOut: true, tripleOut: false }));
      expect(startGame).toHaveBeenCalledWith(10, {
        startScore: 101,
        doubleOut: true,
        tripleOut: false,
        round: 1,
        status: "started",
      });
      expect(navigate).toHaveBeenCalledWith("/game/10");
      expect(setPageError).toHaveBeenCalledWith(null);
      expect(result.current.starting).toBe(false);
    });

    it("shows a page error when the game cannot be started", async () => {
      fetchStub.respond("GET", "/api/game/10/settings", { body: buildGameSettingsResponse() });
      fetchStub.respond("POST", "/api/game/10/start", () => Promise.reject(new Error("network")));
      const { result } = renderFlow({ gameId: 10 });

      await act(async () => {
        await result.current.handleStartGame();
      });

      expect(setPageError).toHaveBeenLastCalledWith(
        "Network error. Please check your connection and try again.",
      );
      fetchStub.respond("POST", "/api/game/10/start", {
        status: 400,
        body: { error: "BAD_REQUEST" },
      });
      await act(async () => {
        await result.current.handleStartGame();
      });
      expect(setPageError).toHaveBeenLastCalledWith("Could not start game. Please try again.");
      expect(navigate).not.toHaveBeenCalled();
      expect(result.current.starting).toBe(false);
    });

    it("does not start without a game", async () => {
      const { result } = renderFlow({ gameId: null });

      await act(async () => {
        await result.current.handleStartGame();
      });

      expect(fetchStub.requests).toHaveLength(0);
      expect(setPageError).not.toHaveBeenCalled();
    });

    it("does not start a second time while the first request is in flight", async () => {
      const pending = deferred<Response>();
      fetchStub.respond("GET", "/api/game/10/settings", { body: buildGameSettingsResponse() });
      fetchStub.respond("POST", "/api/game/10/start", () => pending.promise);
      const { result } = renderFlow({ gameId: 10 });

      let first = Promise.resolve();
      await act(async () => {
        first = result.current.handleStartGame();
        void result.current.handleStartGame();
      });
      expect(result.current.starting).toBe(true);
      await act(async () => {
        void result.current.handleStartGame();
      });

      expect(
        fetchStub.requests.filter((request) => request.path === "/api/game/10/settings"),
      ).toHaveLength(1);
      expect(
        fetchStub.requests.filter((request) => request.path === "/api/game/10/start"),
      ).toHaveLength(1);
      await act(async () => {
        pending.resolve(
          createMockResponse({
            body: buildGameThrowsResponse({ id: 10 }),
            headers: { "content-type": "application/json" },
          }),
        );
        await first;
      });
      expect(navigate).toHaveBeenCalledWith("/game/10");
    });
  });
});
