// @vitest-environment jsdom
import { FakeEventSource } from "@/test/FakeEventSource";

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import type { GameThrowsResponse } from "@/shared/api/game";
import * as gameStore from "@/shared/store/game-state";
import { $gameData } from "@/shared/store";
import * as roomStore from "@/shared/store/game-session";
import { QueryClientWrapper } from "@/test/QueryClientWrapper";
import GamePage from ".";
import { createFetchStub } from "@/test/fetchStub";

function buildGameData(overrides: Partial<GameThrowsResponse> = {}): GameThrowsResponse {
  return {
    type: "full-state",
    id: 1,
    status: "started",
    currentRound: 2,
    activePlayerId: 1,
    currentThrowCount: 0,
    winnerId: null,
    settings: {
      startScore: 301,
      doubleOut: false,
      tripleOut: false,
    },
    players: [
      {
        id: 1,
        name: "Alice",
        score: 301,
        isActive: true,
        isBust: false,
        position: null,
        placement: null,
        throwsInCurrentRound: 0,
        currentRoundThrows: [],
        roundHistory: [
          { throws: [{ value: 20, isDouble: false, isTriple: false, isBust: false }] },
        ],
        isGuest: false,
      },
      {
        id: 2,
        name: "Bob",
        score: 281,
        isActive: false,
        isBust: false,
        position: null,
        placement: null,
        throwsInCurrentRound: 0,
        currentRoundThrows: [],
        roundHistory: [
          { throws: [{ value: 20, isDouble: false, isTriple: false, isBust: false }] },
        ],
        isGuest: false,
      },
    ],
    ...overrides,
  };
}

function renderGamePage(initialEntry: string): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/game/:id" element={<GamePage />} />
        <Route path="*" element={<GamePage />} />
      </Routes>
    </MemoryRouter>,
    { wrapper: QueryClientWrapper },
  );
}

/**
 * Waits inside `act` until the page has loaded game `id` into the game store. Leaving `act`
 * renders the game right away, so a query after it does not race a slow render (#552).
 */
async function settleGameLoad(id: number): Promise<void> {
  await act(
    () =>
      new Promise<void>((resolve) => {
        if ($gameData.get()?.id === id) {
          resolve();

          return;
        }

        const unsubscribe = $gameData.listen((game) => {
          if (game?.id === id) {
            unsubscribe();
            resolve();
          }
        });
      }),
  );
}

let originalScrollIntoView: typeof HTMLElement.prototype.scrollIntoView | undefined;

beforeAll(() => {
  originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterAll(() => {
  if (originalScrollIntoView !== undefined) {
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
});

describe("GamePage", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  beforeEach(() => {
    vi.clearAllMocks();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    window.sessionStorage.clear();
    gameStore.resetGameStore();
    roomStore.resetRoomStore();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
  });

  it("should open no EventSource while the game is running", async () => {
    fetchStub.respond("GET", "/api/game/3", { body: buildGameData({ id: 3 }) });

    renderGamePage("/game/3");
    await settleGameLoad(3);

    expect(await screen.findByRole("button", { name: "Back to Home" })).toBeTruthy();
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it("should render the missing game identifier error when the route param is absent", () => {
    renderGamePage("/game");

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("Game not available")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to start" }).getAttribute("href")).toBe("/start");
    expect(fetchStub.requests).toHaveLength(0);
  });

  it("should render the load error and recover when retry succeeds", async () => {
    fetchStub.respond("GET", "/api/game/9", () =>
      Promise.reject(new Error("Network request failed")),
    );

    renderGamePage("/game/9");

    expect(await screen.findByText("Could not load game")).toBeTruthy();

    fetchStub.respond("GET", "/api/game/9", { body: buildGameData({ id: 9 }) });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(fetchStub.requests.filter((request) => request.path === "/api/game/9")).toHaveLength(
        2,
      );
    });
    await waitFor(() => {
      expect(screen.queryByText("Could not load game")).toBeNull();
    });

    expect(screen.getByRole("button", { name: "Back to Home" })).toBeTruthy();
  });

  it("should show a dismissible page error when exiting the game fails", async () => {
    fetchStub.respond("GET", "/api/game/2", { body: buildGameData({ id: 2 }) });
    fetchStub.respond("PATCH", "/api/game/2/abort", () =>
      Promise.reject(new Error("Abort failed")),
    );

    renderGamePage("/game/2");

    expect(await screen.findByRole("button", { name: "Back to Home" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Back to Home" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes" }));

    expect(await screen.findByText("Game action failed")).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    });

    await waitFor(() => {
      expect(screen.queryByText("Game action failed")).toBeNull();
    });
  });

  it("should open the exit overlay when the back button is clicked", async () => {
    fetchStub.respond("GET", "/api/game/2", { body: buildGameData({ id: 2 }) });

    renderGamePage("/game/2");

    expect(await screen.findByRole("button", { name: "Back to Home" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Back to Home" }));

    expect(await screen.findByText("End Game?")).toBeTruthy();
  });

  it("should disable Yes on the exit overlay while the exit runs", async () => {
    fetchStub.respond("GET", "/api/game/2", { body: buildGameData({ id: 2 }) });
    fetchStub.respond("PATCH", "/api/game/2/abort", () => new Promise(() => {}));

    renderGamePage("/game/2");

    fireEvent.click(await screen.findByRole("button", { name: "Back to Home" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Yes" })).toHaveProperty("disabled", true);
    });
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(
      fetchStub.requests.filter((request) => request.path === "/api/game/2/abort"),
    ).toHaveLength(1);
  });
});
