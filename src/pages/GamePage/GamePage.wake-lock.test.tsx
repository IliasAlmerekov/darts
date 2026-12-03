// @vitest-environment jsdom

import { act, render, waitFor } from "@testing-library/react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameThrowsResponse } from "@/shared/api/game";
import * as gameStore from "@/shared/store/game-state";
import * as roomStore from "@/shared/store/game-session";
import { QueryClientWrapper } from "@/test/QueryClientWrapper";
import GamePage from ".";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";

function setNavigatorWakeLock(request: (type?: WakeLockType) => Promise<WakeLockSentinel>): void {
  Object.defineProperty(navigator, "wakeLock", {
    configurable: true,
    value: {
      request,
    } satisfies Pick<WakeLock, "request">,
  });
}

function buildGameData(status: GameThrowsResponse["status"]): GameThrowsResponse {
  return {
    type: "full-state",
    id: 1,
    status,
    currentRound: status === "started" ? 2 : 1,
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
        isGuest: false,
        position: null,
        placement: null,
        throwsInCurrentRound: 0,
        currentRoundThrows: [],
        roundHistory:
          status === "started"
            ? [{ throws: [{ value: 20, isDouble: false, isTriple: false, isBust: false }] }]
            : [],
      },
      {
        id: 2,
        name: "Bob",
        score: status === "finished" ? 0 : 281,
        isActive: false,
        isBust: false,
        isGuest: false,
        position: status === "finished" ? 1 : null,
        placement: status === "finished" ? 1 : null,
        throwsInCurrentRound: 0,
        currentRoundThrows: [],
        roundHistory:
          status === "started"
            ? [{ throws: [{ value: 20, isDouble: false, isTriple: false, isBust: false }] }]
            : [],
      },
    ],
  };
}

function createMockWakeLockSentinel(release: () => Promise<void>): WakeLockSentinel {
  return {
    type: "screen",
    released: false,
    onrelease: null,
    release,
    addEventListener: (
      _type: string,
      _listener: EventListenerOrEventListenerObject | null,
      _options?: boolean | AddEventListenerOptions,
    ) => {},
    removeEventListener: (
      _type: string,
      _listener: EventListenerOrEventListenerObject | null,
      _options?: boolean | EventListenerOptions,
    ) => {},
    dispatchEvent: (_event: Event) => true,
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

let initialWakeLockDescriptor: PropertyDescriptor | undefined;
let hasOwnWakeLockDescriptor = false;

function restoreNavigatorWakeLock(): void {
  if (hasOwnWakeLockDescriptor && initialWakeLockDescriptor) {
    Object.defineProperty(navigator, "wakeLock", initialWakeLockDescriptor);

    return;
  }

  Reflect.deleteProperty(navigator, "wakeLock");
}

afterAll(() => {
  restoreNavigatorWakeLock();
});

describe("GamePage wake-lock wiring", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    window.sessionStorage.clear();
    gameStore.resetGameStore();
    roomStore.resetRoomStore();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    fetchStub.respond("GET", "/api/game/1", () => new Promise(() => {}));
    hasOwnWakeLockDescriptor = Object.hasOwn(navigator, "wakeLock");
    initialWakeLockDescriptor = Object.getOwnPropertyDescriptor(navigator, "wakeLock");
    restoreNavigatorWakeLock();
  });

  it("should acquire a screen wake lock when the fetched game is started", async () => {
    const releaseMock = vi.fn().mockResolvedValue(undefined);
    const requestMock = vi.fn().mockResolvedValue(createMockWakeLockSentinel(releaseMock));

    setNavigatorWakeLock(requestMock);
    fetchStub.respond("GET", "/api/game/1", { body: buildGameData("started") });

    render(
      <MemoryRouter initialEntries={["/game/1"]}>
        <Routes>
          <Route path="/game/:id" element={<GamePage />} />
          <Route path="/summary/:id" element={<h1>Game summary</h1>} />
        </Routes>
      </MemoryRouter>,
      { wrapper: QueryClientWrapper },
    );

    await waitFor(() => {
      expect(requestMock).toHaveBeenCalledWith("screen");
    });
  });

  it.each([
    ["missing game data", null],
    ["lobby status", buildGameData("lobby")],
    ["finished status", buildGameData("finished")],
  ] as const)("should not acquire a wake lock for %s", async (_label, gameData) => {
    const requestMock = vi
      .fn()
      .mockResolvedValue(createMockWakeLockSentinel(vi.fn().mockResolvedValue(undefined)));

    setNavigatorWakeLock(requestMock);

    if (gameData !== null) {
      fetchStub.respond("GET", "/api/game/1", { body: gameData });
    }

    render(
      <MemoryRouter initialEntries={["/game/1"]}>
        <Routes>
          <Route path="/game/:id" element={<GamePage />} />
          <Route path="/summary/:id" element={<h1>Game summary</h1>} />
        </Routes>
      </MemoryRouter>,
      { wrapper: QueryClientWrapper },
    );
    await act(async () => {
      await flushMicrotasks();
    });

    expect(requestMock).not.toHaveBeenCalled();
  });

  it("should release the wake lock when the game transitions from started to finished", async () => {
    const releaseMock = vi.fn().mockResolvedValue(undefined);
    const requestMock = vi.fn().mockResolvedValue(createMockWakeLockSentinel(releaseMock));

    setNavigatorWakeLock(requestMock);
    let resolveLoad: (response: Response) => void = () => {};

    gameStore.acceptGame(buildGameData("started"));
    fetchStub.respond(
      "GET",
      "/api/game/1",
      () =>
        new Promise<Response>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    render(
      <MemoryRouter initialEntries={["/game/1"]}>
        <Routes>
          <Route path="/game/:id" element={<GamePage />} />
          <Route path="/summary/:id" element={<h1>Game summary</h1>} />
        </Routes>
      </MemoryRouter>,
      { wrapper: QueryClientWrapper },
    );
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith("screen"));
    await act(async () => {
      resolveLoad(
        createMockResponse({
          body: buildGameData("finished"),
          headers: { "content-type": "application/json" },
        }),
      );
    });

    await waitFor(() => {
      expect(releaseMock).toHaveBeenCalledTimes(1);
    });
  });

  it("should acquire the wake lock when the game transitions from lobby to started", async () => {
    const releaseMock = vi.fn().mockResolvedValue(undefined);
    const requestMock = vi.fn().mockResolvedValue(createMockWakeLockSentinel(releaseMock));

    setNavigatorWakeLock(requestMock);
    let resolveLoad: (response: Response) => void = () => {};

    gameStore.acceptGame(buildGameData("lobby"));
    fetchStub.respond(
      "GET",
      "/api/game/1",
      () =>
        new Promise<Response>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    render(
      <MemoryRouter initialEntries={["/game/1"]}>
        <Routes>
          <Route path="/game/:id" element={<GamePage />} />
          <Route path="/summary/:id" element={<h1>Game summary</h1>} />
        </Routes>
      </MemoryRouter>,
      { wrapper: QueryClientWrapper },
    );
    expect(requestMock).not.toHaveBeenCalled();
    await act(async () => {
      resolveLoad(
        createMockResponse({
          body: buildGameData("started"),
          headers: { "content-type": "application/json" },
        }),
      );
    });

    await waitFor(() => {
      expect(requestMock).toHaveBeenCalledWith("screen");
    });
  });

  it("should release the wake lock when the hook unmounts", async () => {
    const releaseMock = vi.fn().mockResolvedValue(undefined);
    const requestMock = vi.fn().mockResolvedValue(createMockWakeLockSentinel(releaseMock));

    setNavigatorWakeLock(requestMock);
    fetchStub.respond("GET", "/api/game/1", { body: buildGameData("started") });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/game/1"]}>
        <Routes>
          <Route path="/game/:id" element={<GamePage />} />
          <Route path="/summary/:id" element={<h1>Game summary</h1>} />
        </Routes>
      </MemoryRouter>,
      { wrapper: QueryClientWrapper },
    );

    await waitFor(() => {
      expect(requestMock).toHaveBeenCalledWith("screen");
    });

    unmount();

    await waitFor(() => {
      expect(releaseMock).toHaveBeenCalledTimes(1);
    });
  });
});
