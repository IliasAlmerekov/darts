// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { createElement, useState, type ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { queryClient } from "@/shared/query/queryClient";
import * as summaryActions from "./lib/summaryActions";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as gameApi from "@/shared/api/game";
import { gameQueries } from "@/shared/query/game.queries";
import { createQueryClient } from "@/shared/query/queryClient";
import { useGameSummaryPage } from "./useGameSummaryPage";
import type { SummaryOutcome } from "./lib/summaryActions";

const outcomes = vi.fn<() => Promise<SummaryOutcome>>();
let runSummaryAction: ReturnType<typeof vi.spyOn>;
let enterRematchLobby: ReturnType<typeof vi.spyOn>;
let navigate: ReturnType<typeof vi.spyOn>;
let router: ReturnType<typeof createMemoryRouter>;
let fetchStub: ReturnType<typeof createFetchStub>;

/** The summary entry the router starts on; a test may add the game page's route state. */
let initialEntry:
  string | { pathname: string; state: { finishedGameId: number; stateVersion?: string } } =
  "/summary/42";

const client = createQueryClient();

function Wrapper({ children }: { children: ReactNode }): ReactNode {
  const [testRouter] = useState(() => {
    const value = createMemoryRouter(
      [
        { path: "/summary/:id", element: children },
        { path: "/game/:id", element: null },
        { path: "/start/:id", element: null },
      ],
      { initialEntries: [initialEntry] },
    );

    router = value;
    navigate = vi.spyOn(value, "navigate");

    return value;
  });

  return createElement(
    QueryClientProvider,
    { client },
    createElement(RouterProvider, { router: testRouter }),
  );
}

describe("useGameSummaryPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    outcomes.mockReset();
    runSummaryAction = vi.spyOn(summaryActions, "runSummaryAction");
    enterRematchLobby = vi.spyOn(summaryActions, "enterRematchLobby");
    client.clear();
    queryClient.clear();
    queryClient.setQueryData(gameQueries.tablet().queryKey, {
      game: { id: 77, status: "lobby" },
      lastFinishedGameId: null,
    });
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    initialEntry = "/summary/42";
    vi.stubGlobal(
      "Audio",
      class {
        volume = 1;
        currentTime = 0;
        readyState = 1;
        error = null;
        play() {
          return Promise.resolve();
        }
        pause() {}
        load() {}
        addEventListener() {}
      },
    );
    const headers = { "Content-Type": "application/json" };
    let rematchOutcome: SummaryOutcome | undefined;

    for (const id of [42, 43]) {
      fetchStub.respond("DELETE", `/api/game/${id}/throw/delta`, async () => {
        const outcome = await outcomes();

        if (outcome.kind === "failed") {
          return createMockResponse({ status: 400, headers, body: { message: outcome.message } });
        }

        if (outcome.kind === "leave") {
          return createMockResponse({ status: 409, headers, body: { error: "GAME_NOT_NEWEST" } });
        }

        return createMockResponse({
          headers,
          body: {
            success: true,
            gameId: id,
            stateVersion: "1",
            scoreboardDelta: { changedPlayers: [], status: "started", currentRound: 1 },
            serverTs: "now",
          },
        });
      });
      fetchStub.respond("GET", `/api/game/${id}/settings`, async () => {
        rematchOutcome = await outcomes();

        if (rematchOutcome.kind === "failed") {
          return createMockResponse({
            status: 400,
            headers,
            body: { message: rematchOutcome.message },
          });
        }

        return createMockResponse({
          headers,
          body: {
            gameId: id,
            status: "finished",
            startScore: 501,
            doubleOut: false,
            tripleOut: false,
          },
        });
      });
      fetchStub.respond("POST", `/api/room/${id}/rematch`, async () => {
        const outcome = rematchOutcome ?? (await outcomes());

        if (outcome.kind === "failed") {
          return createMockResponse({ status: 400, headers, body: { message: outcome.message } });
        }

        return createMockResponse({
          headers,
          body: { success: true, gameId: 77, invitationLink: "/invite/77" },
        });
      });
    }

    fetchStub.respond("POST", "/api/game/77/start", () => {
      const outcome = rematchOutcome;

      if (outcome?.kind === "leave") {
        return Promise.resolve(
          createMockResponse({ status: 400, headers, body: { message: outcome.message } }),
        );
      }

      return Promise.resolve(
        createMockResponse({
          headers,
          body: {
            id: 77,
            status: "started",
            currentRound: 1,
            currentThrowCount: 0,
            players: [],
            settings: { startScore: 501, doubleOut: false, tripleOut: false },
          },
        }),
      );
    });
    client.setQueryData(gameQueries.finished(42).queryKey, []);
    client.setQueryData(gameQueries.finished(43).queryKey, []);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps the lock while an action runs and after navigation", async () => {
    let finish: (value: { kind: "navigate"; path: string }) => void = () => {};

    outcomes.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.handleUndo();
      void result.current.handlePlayAgain();
    });
    expect(result.current.isActionPending).toBe(true);
    expect(runSummaryAction).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish({ kind: "navigate", path: "/game/42" });
      await pending;
    });
    expect(navigate).toHaveBeenCalledWith("/game/42", expect.anything());
    expect(router.state.location.pathname).toBe("/game/42");
    expect(result.current.isActionPending).toBe(true);
  });

  // #580
  it.each([
    ["the version the game page passed", { finishedGameId: 42, stateVersion: "v5" }, '"v5"'],
    ["no version without one in the route state", { finishedGameId: 42 }, null],
  ])("undo sends %s as If-Match", async (_label, state, ifMatch) => {
    initialEntry = { pathname: "/summary/42", state };
    outcomes.mockResolvedValue({ kind: "navigate", path: "/game/42" });
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });

    await act(async () => {
      await result.current.handleUndo();
    });

    const undoRequest = fetchStub.requests.find(({ method }) => method === "DELETE");
    expect(new Headers(undoRequest?.init?.headers).get("If-Match")).toBe(ifMatch);
  });

  it("shows a failure and unlocks for a retry", async () => {
    outcomes.mockResolvedValue({ kind: "failed", message: "Failed" });
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });
    await act(async () => {
      await result.current.handleBackToStart();
    });
    expect(result.current.error).toBe("Failed");
    expect(result.current.isActionPending).toBe(false);
    await act(async () => {
      await result.current.handleBackToStart();
    });
    expect(runSummaryAction).toHaveBeenCalledTimes(2);
  });

  it("keeps the lock and enters a created lobby only after the delay", async () => {
    vi.useFakeTimers();
    outcomes.mockResolvedValue({
      kind: "leave",
      path: "/start/77",
      lobbyGameId: 77,
      message: "Failed",
    });
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });
    await act(async () => {
      await result.current.handlePlayAgain();
    });
    expect(result.current.error).toBe("Failed");
    expect(result.current.leaving).toBe(true);
    expect(result.current.isActionPending).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(enterRematchLobby).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(enterRematchLobby).toHaveBeenCalledWith(42, 77);
    expect(navigate).toHaveBeenCalledWith("/start/77", expect.objectContaining({ replace: true }));
    expect(router.state.location.pathname).toBe("/start/77");
  });

  it.each([
    { kind: "failed" as const, message: "Failed" },
    { kind: "leave" as const, path: "/start/77", lobbyGameId: 77, message: "Failed" },
  ])("clears the old game's $kind state when the route changes", async (outcome) => {
    vi.useFakeTimers();
    outcomes.mockResolvedValue(outcome);
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });

    await act(async () => {
      await result.current.handlePlayAgain();
    });
    expect(result.current.error).toBe("Failed");
    expect(result.current.leaving).toBe(outcome.kind === "leave");

    act(() => {
      void router.navigate("/summary/43");
    });
    vi.mocked(router.navigate).mockClear();
    expect(result.current.error).toBeNull();
    expect(result.current.leaving).toBe(false);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/summary/43");
    expect(enterRematchLobby).not.toHaveBeenCalled();
  });

  it("ignores a leave result that arrives after the route changes", async () => {
    vi.useFakeTimers();

    let finish: (value: {
      kind: "leave";
      path: string;
      lobbyGameId: number;
      message: string;
    }) => void = () => {};

    outcomes.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });
    let pending = Promise.resolve();
    act(() => {
      pending = result.current.handlePlayAgain();
    });
    act(() => {
      void router.navigate("/summary/43");
    });
    vi.mocked(router.navigate).mockClear();
    await act(async () => {
      finish({ kind: "leave", path: "/start/77", lobbyGameId: 77, message: "Failed" });
      await pending;
    });
    expect(result.current.error).toBeNull();
    expect(result.current.leaving).toBe(false);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/summary/43");
    expect(enterRematchLobby).not.toHaveBeenCalled();
  });

  it("does not refetch the released finished game after navigation", async () => {
    const fetchFinished = vi.spyOn(gameApi, "getFinishedGame");
    outcomes.mockResolvedValue({ kind: "navigate", path: "/game/42" });
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });
    await act(async () => {
      await result.current.handleUndo();
    });
    await act(async () => {
      await client.invalidateQueries({ queryKey: gameQueries.finished(42).queryKey });
    });
    expect(router.state.location.pathname).toBe("/game/42");
    expect(fetchFinished).not.toHaveBeenCalled();
  });

  it.each([
    { kind: "navigate" as const, path: "/game/42" },
    { kind: "leave" as const, path: "/start/77", lobbyGameId: 77, message: "old" },
    { kind: "failed" as const, message: "old" },
  ])("lets the new route act when an old $kind result arrives", async (oldOutcome) => {
    let finish: (value: typeof oldOutcome) => void = () => {};

    outcomes.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    let finishNew: (value: { kind: "failed"; message: string }) => void = () => {};

    outcomes.mockReturnValueOnce(
      new Promise((resolve) => {
        finishNew = resolve;
      }),
    );
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });
    let oldPending = Promise.resolve();
    act(() => {
      oldPending = result.current.handleUndo();
    });
    act(() => {
      void router.navigate("/summary/43");
    });
    vi.mocked(router.navigate).mockClear();
    let newPending = Promise.resolve();
    act(() => {
      newPending = result.current.handlePlayAgain();
    });
    expect(runSummaryAction).toHaveBeenCalledTimes(2);
    await act(async () => {
      finish(oldOutcome);
      await oldPending;
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/summary/43");
    expect(result.current.error).toBeNull();
    expect(result.current.leaving).toBe(false);
    expect(result.current.isActionPending).toBe(true);
    await act(async () => {
      finishNew({ kind: "failed", message: "new" });
      await newPending;
    });
    expect(result.current.error).toBe("new");
    expect(result.current.isActionPending).toBe(false);
  });

  it("does not let a result from an earlier visit unlock a later visit to the same game", async () => {
    let finishOld: (value: { kind: "failed"; message: string }) => void = () => {};
    let finishNew: (value: { kind: "failed"; message: string }) => void = () => {};

    outcomes
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishOld = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishNew = resolve;
        }),
      );
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });
    let oldPending = Promise.resolve();
    act(() => {
      oldPending = result.current.handleUndo();
    });
    act(() => {
      void router.navigate("/summary/43");
    });
    vi.mocked(router.navigate).mockClear();
    act(() => {
      void router.navigate("/summary/42");
    });
    vi.mocked(router.navigate).mockClear();
    expect(result.current.isActionPending).toBe(false);
    let newPending = Promise.resolve();
    act(() => {
      newPending = result.current.handlePlayAgain();
    });
    expect(runSummaryAction).toHaveBeenCalledTimes(2);
    await act(async () => {
      finishOld({ kind: "failed", message: "old" });
      await oldPending;
    });
    expect(result.current.error).toBeNull();
    expect(result.current.isActionPending).toBe(true);
    await act(async () => {
      finishNew({ kind: "failed", message: "new" });
      await newPending;
    });
    expect(result.current.error).toBe("new");
  });

  it("ignores an action result after unmount", async () => {
    let finish: (value: { kind: "navigate"; path: string }) => void = () => {};

    outcomes.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result, unmount } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });
    let pending = Promise.resolve();
    act(() => {
      pending = result.current.handleUndo();
    });
    unmount();
    await act(async () => {
      finish({ kind: "navigate", path: "/game/42" });
      await pending;
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/summary/42");
  });

  it.each([
    { kind: "failed" as const, message: "old" },
    { kind: "leave" as const, path: "/start/77", lobbyGameId: 77, message: "old" },
  ])("does not revive a completed $kind result on returning to the same game", async (outcome) => {
    vi.useFakeTimers();
    outcomes
      .mockResolvedValueOnce(outcome)
      .mockResolvedValueOnce({ kind: "failed", message: "new" });
    const { result } = renderHook(() => useGameSummaryPage(), { wrapper: Wrapper });
    await act(async () => {
      await result.current.handleUndo();
    });
    act(() => {
      void router.navigate("/summary/43");
    });
    vi.mocked(router.navigate).mockClear();
    act(() => {
      void router.navigate("/summary/42");
    });
    vi.mocked(router.navigate).mockClear();
    expect(result.current.error).toBeNull();
    expect(result.current.leaving).toBe(false);
    expect(result.current.isActionPending).toBe(false);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/summary/42");
    expect(enterRematchLobby).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.handleUndo();
    });
    expect(result.current.error).toBe("new");
  });
});
