// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFetchStub } from "@/test/fetchStub";
import { queryClient } from "@/shared/query/queryClient";
import { resetGameStore } from "@/shared/store";
import { buildFinishedPlayerResponses } from "@/shared/types/game.test-support";
import GameSummaryPage from ".";
import { gameSummaryLoader } from "./gameSummaryLoader";
import { UniversalSkeleton } from "@/shared/ui/skeletons";

let fetchStub: ReturnType<typeof createFetchStub>;

function respondFinished(players = buildFinishedPlayerResponses()): void {
  fetchStub.respond("GET", "/api/game/42/finished", {
    body: {
      gameId: 42,
      winnerRoundsPlayed: 4,
      winnerRoundAverage: 60,
      finishedPlayers: players.map((player) => ({ ...player })),
    },
  });
}

function renderSummaryRoute(path = "/summary/42"): ReturnType<typeof render> {
  const router = createMemoryRouter(
    [
      {
        path: "/summary/:id",
        element: <GameSummaryPage />,
        hydrateFallbackElement: <UniversalSkeleton />,
        loader: gameSummaryLoader,
        errorElement: <h1>Route error</h1>,
      },
      { path: "/details/:id", element: <h1>Game details</h1> },
    ],
    { initialEntries: [path] },
  );

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("GameSummaryPage route", () => {
  beforeEach(() => {
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    queryClient.clear();
    resetGameStore();
    fetchStub.respond("GET", "/api/tablet/game", { body: { game: null, lastFinishedGameId: 42 } });
  });

  it("should move an older game's summary to its details, without Undo and Rematch", async () => {
    fetchStub.respond("GET", "/api/tablet/game", { body: { game: null, lastFinishedGameId: 56 } });

    renderSummaryRoute("/summary/55");

    expect(await screen.findByRole("heading", { name: "Game details" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play Again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Return to game" })).toBeNull();
    expect(fetchStub.requests.some(({ path }) => path.endsWith("/finished"))).toBe(false);
  });

  it("should show Undo and Rematch on the last finished game's summary", async () => {
    respondFinished();

    renderSummaryRoute("/summary/42");

    expect(await screen.findByRole("button", { name: "Play Again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Return to game" })).toBeTruthy();
  });

  it("should render the summary after a reload, when the game store is empty", async () => {
    respondFinished();

    renderSummaryRoute();

    expect(await screen.findByRole("button", { name: "Play Again" })).toBeTruthy();
    expect(screen.getAllByText("Alice").length).toBeGreaterThan(0);
  });

  it("should render the standings and request no settings, even when the settings request would fail", async () => {
    respondFinished();

    renderSummaryRoute();

    expect(await screen.findByRole("button", { name: "Play Again" })).toBeTruthy();
    expect(screen.getAllByText("Alice").length).toBeGreaterThan(0);
    expect(screen.queryByText("Game settings are unavailable")).toBeNull();
    expect(fetchStub.requests.some(({ path }) => path.endsWith("/settings"))).toBe(false);
  });

  it("shows the second lobby seat as the winner on the podium in placement order", async () => {
    respondFinished([
      {
        playerId: 1,
        username: "Alice",
        position: 0,
        placement: 2,
        roundsPlayed: 5,
        roundAverage: 50,
      },
      {
        playerId: 2,
        username: "Bob",
        position: 1,
        placement: 1,
        roundsPlayed: 4,
        roundAverage: 60,
      },
    ]);

    renderSummaryRoute();

    const winner = await screen.findByRole("heading", { name: "Bob" });
    expect(
      screen.getAllByRole("heading", { name: /Alice|Bob/ }).map((heading) => heading.textContent),
    ).toEqual(["Bob", "Alice"]);
    expect(screen.getByText("WINNER").parentElement?.contains(winner)).toBe(true);
    expect(screen.getByText("1.").parentElement?.contains(winner)).toBe(true);
  });

  it.each(["abc", "0", "-5", "1e3"])(
    "should hand /summary/%s to the route error element and send no request",
    async (id) => {
      renderSummaryRoute(`/summary/${id}`);

      expect(await screen.findByRole("heading", { name: "Route error" })).toBeTruthy();
      expect(fetchStub.requests.some(({ path }) => path === "/api/tablet/game")).toBe(false);
      expect(fetchStub.requests.some(({ path }) => path.endsWith("/finished"))).toBe(false);
      expect(fetchStub.requests.some(({ path }) => path.endsWith("/settings"))).toBe(false);
    },
  );

  // #100
  describe("while Undo is pending", () => {
    beforeEach(() => {
      respondFinished();
      fetchStub.respond("DELETE", "/api/game/42/throw/delta", () => new Promise(() => {}));
    });

    async function clickUndo(): Promise<void> {
      renderSummaryRoute();
      fireEvent.click(await screen.findByRole("button", { name: "Return to game" }));
    }

    it("should send no second Undo", async () => {
      await clickUndo();

      fireEvent.click(screen.getByRole("button", { name: "Return to game" }));

      expect(
        fetchStub.requests.filter(
          ({ method, path }) => method === "DELETE" && path === "/api/game/42/throw/delta",
        ),
      ).toHaveLength(1);
    });

    it("should not start a rematch from Play Again", async () => {
      await clickUndo();

      fireEvent.click(screen.getByRole("button", { name: "Play Again" }));

      expect(fetchStub.requests.some(({ path }) => path.endsWith("/start"))).toBe(false);
    });

    it("should not create a rematch room from Back To Start", async () => {
      await clickUndo();

      fireEvent.click(screen.getByRole("button", { name: "Back To Start" }));

      expect(fetchStub.requests.some(({ path }) => path.endsWith("/rematch"))).toBe(false);
    });
  });
});
