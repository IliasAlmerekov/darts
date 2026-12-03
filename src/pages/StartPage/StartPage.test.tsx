// @vitest-environment jsdom
import { FakeEventSource } from "@/test/FakeEventSource";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { createFetchStub } from "@/test/fetchStub";
import { settleQueries } from "@/test/settleQueries";
import { createMockResponse } from "@/shared/api/test-utils";
import type { GameThrowsResponse, GameSettingsResponse } from "@/shared/api/game";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { createQueryClient } from "@/shared/query/queryClient";
import { queryClient } from "@/shared/query/queryClient";
import StartPage from "./StartPage";
import {
  resetRoomStore,
  resetGameStore,
  resetPreCreateGameSettings,
  setInvitation,
} from "@/shared/store";
import { buildBackendPlayer, buildGameThrowsResponse } from "@/shared/types/game.test-support";

const getGameThrowsResponse = vi.fn<() => Promise<GameThrowsResponse>>();
const getGameSettingsResponse = vi.fn<() => Promise<GameSettingsResponse>>();
const createRoomResponse = vi.fn<() => Promise<never>>();

// ---------------------------------------------------------------------------
// FakeEventSource — browser API boundary stub
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// MockAudio — browser API boundary stub
// ---------------------------------------------------------------------------

class MockAudio {
  volume = 1;
  play = vi.fn().mockResolvedValue(undefined);
  constructor(_src?: string) {}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// The query client of the last renderStartPage call, which findSeat waits on.
let currentClient: QueryClient | null = null;

/** Waits in `act` until the lobby players answered, then finds the seat of `name` (#552). */
async function findSeat(name: string): Promise<HTMLElement> {
  if (currentClient !== null) {
    await settleQueries(currentClient);
  }

  return screen.findByText(name);
}

function renderStartPage(path: string): void {
  const router = createMemoryRouter([{ path: "/start/:id?", element: <StartPage /> }], {
    initialEntries: [path],
  });

  const client = createQueryClient();
  currentClient = client;

  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("StartPage", () => {
  beforeEach(() => {
    currentClient = null;
    vi.clearAllMocks();
    FakeEventSource.last = null;
    sessionStorage.clear();
    resetRoomStore();
    resetGameStore();
    resetPreCreateGameSettings();
    queryClient.clear();
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal("Audio", MockAudio);
    getGameThrowsResponse.mockReset().mockResolvedValue(buildGameThrowsResponse());
    getGameSettingsResponse.mockReset();
    createRoomResponse.mockReset();
    const fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);

    for (const id of [1, 42]) {
      fetchStub.respond("GET", `/api/game/${id}`, async () =>
        createMockResponse({
          headers: { "Content-Type": "application/json" },
          body: await getGameThrowsResponse(),
        }),
      );
      fetchStub.respond("GET", `/api/game/${id}/settings`, async () =>
        createMockResponse({
          headers: { "Content-Type": "application/json" },
          body: await getGameSettingsResponse(),
        }),
      );
    }

    fetchStub.respond("POST", "/api/room/create", () => createRoomResponse());
  });

  afterEach(() => {
    // Unmount before the store resets: a mounted page would re-render outside act().
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    resetRoomStore();
    resetGameStore();
  });

  it("should disable guest button when 10/10 players have joined", async () => {
    setInvitation({ gameId: 1, invitationLink: "/invite/1" });
    getGameThrowsResponse.mockResolvedValueOnce(
      buildGameThrowsResponse({
        id: 1,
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

    renderStartPage("/start/1");

    await findSeat("Player 10");

    expect(screen.getByRole("button", { name: "Play as a guest" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("should render the guest button in the action row next to Start when the page loads", async () => {
    setInvitation({ gameId: 1, invitationLink: "/invite/1" });
    getGameThrowsResponse.mockResolvedValueOnce(buildGameThrowsResponse({ id: 1 }));

    renderStartPage("/start/1");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Play as a guest" })).toBeTruthy();
    });

    const guestButton = screen.getByRole("button", { name: "Play as a guest" });
    expect(guestButton).toBeTruthy();

    expect(screen.queryByText("Play as a guest")).toBeNull();
    expect(screen.getByRole("img", { name: "Play as a guest" })).toBeTruthy();
    expect(guestButton.querySelector("svg")).toBeNull();
  });

  it("should stop the guest button icon from being dragged as a native image", async () => {
    setInvitation({ gameId: 1, invitationLink: "/invite/1" });
    getGameThrowsResponse.mockResolvedValueOnce(buildGameThrowsResponse({ id: 1 }));

    renderStartPage("/start/1");

    const guestIcon = await screen.findByRole("img", { name: "Play as a guest" });
    expect(guestIcon.getAttribute("draggable")).toBe("false");
  });

  it("should render page-level error and allow dismissing it when room creation fails", async () => {
    createRoomResponse.mockRejectedValueOnce(new Error("server error"));

    renderStartPage("/start");

    const createGameButtons = screen.getAllByRole("button", { name: "Create Game" });
    const firstCreateButton = createGameButtons.at(0);
    expect(firstCreateButton).toBeTruthy();
    await act(async () => {
      if (firstCreateButton) {
        fireEvent.click(firstCreateButton);
      }
    });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  it("should show Created state for disabled create button when a game is already created", async () => {
    setInvitation({ gameId: 1, invitationLink: "/invite/1" });
    getGameThrowsResponse.mockResolvedValueOnce(buildGameThrowsResponse({ id: 1 }));

    renderStartPage("/start/1");

    await waitFor(() => {
      const createdText = screen.getByText("Created");
      const createdButton = createdText.closest("button");
      expect(createdButton).toBeTruthy();
      expect(createdButton?.getAttribute("disabled")).toBe("");
    });
  });

  it("should render Create Game actions as icon buttons when the start page is visible", () => {
    renderStartPage("/start");

    const createButtons = screen.getAllByRole("button", { name: "Create Game" });
    expect(createButtons.length).toBe(2);

    for (const createButton of createButtons) {
      // The button should render and include an icon image.
      expect(createButton).toBeTruthy();
      expect(createButton.querySelector("img")).toBeTruthy();
    }
  });

  it("should resolve relative invitation links on the frontend origin when copying the invite link", async () => {
    setInvitation({ gameId: 42, invitationLink: "/api/invite/join/abc" });
    getGameThrowsResponse.mockResolvedValueOnce(buildGameThrowsResponse({ id: 42 }));

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      "navigator",
      // SAFETY: the object's prototype is the real navigator, so it has every Navigator member.
      Object.assign(Object.create(navigator) as Navigator, {
        clipboard: { writeText: writeTextMock },
      }),
    );

    renderStartPage("/start/42");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Copy Invite Link" })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy Invite Link" }));
    });

    expect(writeTextMock).toHaveBeenCalledWith("http://localhost:3000/api/invite/join/abc");
  });

  it("should preserve absolute invitation links from the backend when copying the invite link", async () => {
    setInvitation({
      gameId: 42,
      invitationLink: "https://example.com/api/invite/join/abc",
    });
    getGameThrowsResponse.mockResolvedValueOnce(buildGameThrowsResponse({ id: 42 }));

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      "navigator",
      // SAFETY: the object's prototype is the real navigator, so it has every Navigator member.
      Object.assign(Object.create(navigator) as Navigator, {
        clipboard: { writeText: writeTextMock },
      }),
    );

    renderStartPage("/start/42");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Copy Invite Link" })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy Invite Link" }));
    });

    expect(writeTextMock).toHaveBeenCalledWith("https://example.com/api/invite/join/abc");
  });

  it("should keep Start label while button is disabled during game start", async () => {
    setInvitation({ gameId: 1, invitationLink: "/invite/1" });
    getGameThrowsResponse.mockResolvedValueOnce(
      buildGameThrowsResponse({
        id: 1,
        players: [
          buildBackendPlayer({ id: 1, name: "Player 1", isActive: true, position: 0 }),
          buildBackendPlayer({ id: 2, name: "Player 2", isActive: false, position: 1 }),
        ],
      }),
    );
    // getGameSettings never resolves — keeps component in "starting" state
    getGameSettingsResponse.mockReturnValue(new Promise(() => {}));

    renderStartPage("/start/1");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
    });

    // Wait for players to load (so start is enabled)
    await findSeat("Player 2");
    expect(screen.getByRole("button", { name: "Start" })).toHaveProperty("disabled", false);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });

    const startButton = screen.getByRole("button", { name: "Start" });
    expect(startButton).toHaveProperty("disabled", true);
  });

  it("should pass live player data from useStartPage into LivePlayersList when players load", async () => {
    setInvitation({ gameId: 1, invitationLink: "/invite/1" });
    getGameThrowsResponse.mockResolvedValueOnce(
      buildGameThrowsResponse({
        id: 1,
        players: [buildBackendPlayer({ id: 7, name: "Alex", isActive: true, position: 0 })],
      }),
    );

    renderStartPage("/start/1");

    await findSeat("Alex");
  });
});
