// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFetchStub } from "@/test/fetchStub";
import { settleRouter } from "@/test/settleRouter";
import * as statisticsApi from "@/shared/api/statistics";
import { queryClient } from "@/shared/query/queryClient";
import { buildFinishedGame } from "@/shared/types/game.test-support";
import styles from "./GamesOverviewPage.module.css";
import GamesOverviewPage from "./GamesOverviewPage";
import { gamesOverviewLoader } from "./gamesOverviewLoader";
import { UniversalSkeleton } from "@/shared/ui/skeletons";

const GAMES = [
  buildFinishedGame({
    id: 1,
    winnerRounds: 12,
    winnerName: "Alice",
    playersCount: 4,
    date: "2024-01-15T00:00:00Z",
  }),
  buildFinishedGame({
    id: 2,
    winnerRounds: 8,
    winnerName: "Bob",
    playersCount: 3,
    date: "2024-01-10T00:00:00Z",
  }),
];

type Router = ReturnType<typeof createMemoryRouter>;

async function renderPage(path = "/games"): Promise<Router> {
  const router = createMemoryRouter(
    [
      {
        path: "/games",
        element: <GamesOverviewPage />,
        hydrateFallbackElement: <UniversalSkeleton />,
        loader: gamesOverviewLoader,
      },
    ],
    { initialEntries: [path] },
  );

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await settleRouter(router);

  return router;
}

describe("GamesOverviewPage", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  let getGamesOverviewMock: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    getGamesOverviewMock = vi.spyOn(statisticsApi, "getGamesOverview");
    queryClient.clear();
  });

  it("should render loading indicator during pagination navigation", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: GAMES.map((game) => ({ ...game })), total: 20 },
    });
    await renderPage();
    await screen.findByText("Alice");

    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=9", () => new Promise(() => {}));
    fireEvent.click(screen.getByRole("link", { name: /go to next page/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toBeTruthy();
    });
  });

  it("should render game cards when data loads successfully", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: GAMES.map((game) => ({ ...game })), total: 2 },
    });
    await renderPage();

    expect(await screen.findByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("should render error message when API request fails", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", () =>
      Promise.reject(new Error("Network error")),
    );
    await renderPage();

    expect(await screen.findByText("Could not load games overview")).toBeTruthy();
  });

  it("should render retry button when API request fails", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", () =>
      Promise.reject(new Error("Network error")),
    );
    await renderPage();

    expect(await screen.findByRole("button", { name: /retry/i })).toBeTruthy();
  });

  it("should refetch without a route reload when retry is clicked", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", () =>
      Promise.reject(new Error("Network error")),
    );
    await renderPage();

    const retry = await screen.findByRole("button", { name: /retry/i });
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: GAMES.map((game) => ({ ...game })), total: 2 },
    });
    fireEvent.click(retry);

    expect(await screen.findByText("Alice")).toBeTruthy();
    expect(getGamesOverviewMock).toHaveBeenCalledTimes(2);
  });

  it("should render empty state message when games list is empty and no error", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: [], total: 0 },
    });
    await renderPage();

    expect(await screen.findByText(/no games/i)).toBeTruthy();
  });

  it("should not show error or loading state when data is present", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: GAMES.map((game) => ({ ...game })), total: 2 },
    });
    await renderPage();

    await screen.findByText("Alice");

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
  });

  it("should render game date, players count, winner name and rounds when games load", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: {
        limit: 9,
        offset: 0,
        items: GAMES.slice(0, 1).map((game) => ({ ...game })),
        total: 1,
      },
    });
    await renderPage();

    await screen.findByText("Alice");

    expect(screen.getByText("4")).toBeTruthy(); // playersCount
    expect(screen.getByText("12")).toBeTruthy(); // winnerRounds
  });

  it("should render game stats with CSS module classes instead of global class strings when games load", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: {
        limit: 9,
        offset: 0,
        items: GAMES.slice(0, 1).map((game) => ({ ...game })),
        total: 1,
      },
    });
    await renderPage();

    await screen.findByText("Alice");

    const playersValue = screen.getByText("4");
    const playersLabel = playersValue.parentElement;

    expect(playersLabel?.className).toContain(styles.statLabel);
    expect(playersLabel?.className).not.toBe("stat-label");
    expect(playersValue.className).toContain(styles.statValue);
    expect(playersValue.className).not.toBe("stat-value");
  });

  it("should render an explicit error state when game data is incomplete", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: {
        limit: 9,
        offset: 0,
        items: [{ id: 3, winnerRounds: 4, winnerName: null, playersCount: 2, date: null }],
        total: 1,
      },
    });
    await renderPage();

    expect(await screen.findByText("Could not load games overview")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /details/i })).toBeNull();
    expect(screen.queryByText("Unknown")).toBeNull();
    expect(screen.queryByText("Unknown date")).toBeNull();
  });

  it("should render detail link for each game card when games load", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: GAMES.map((game) => ({ ...game })), total: 2 },
    });
    await renderPage();

    await screen.findByText("Alice");

    const links = screen.getAllByRole("link", { name: /details/i });
    expect(links).toHaveLength(2);
  });

  it("should display pagination with correct page info when enough games exist", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: GAMES.map((game) => ({ ...game })), total: 27 },
    });
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=9", {
      body: { limit: 9, offset: 9, items: GAMES.map((game) => ({ ...game })), total: 27 },
    });
    await renderPage();

    // Page 1 of 3 (27 items, limit=9)
    expect(await screen.findByText(/page 1 of/i)).toBeTruthy();
  });

  it("should show the first page and page forward from it when the offset param is invalid", async () => {
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=0", {
      body: { limit: 9, offset: 0, items: GAMES.map((game) => ({ ...game })), total: 27 },
    });
    fetchStub.respond("GET", "/api/games/overview?limit=9&offset=9", {
      body: { limit: 9, offset: 9, items: GAMES.map((game) => ({ ...game })), total: 27 },
    });
    await renderPage("/games?offset=abc");

    expect(await screen.findByText(/page 1 of 3/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: /go to next page/i }));

    await waitFor(() => {
      expect(getGamesOverviewMock).toHaveBeenLastCalledWith(9, 9, expect.any(AbortSignal));
    });
  });
});
