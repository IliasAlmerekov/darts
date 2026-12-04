// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_PLAYER_STATS_PARAMS, statsQueries } from "@/shared/query/statistics.queries";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/shared/query/queryClient";
import { createFetchStub } from "@/test/fetchStub";
import { settleQueries } from "@/test/settleQueries";
import * as playerStats from "./usePlayerStats";
import userIcon from "@/assets/icons/user-blue.svg";
import type { PlayerProps } from "@/types";
import StatisticsPage from "./StatisticsPage";

const PLAYERS = [
  { id: 1, playerId: 1, name: "Alice", scoreAverage: 55.5, gamesPlayed: 10 },
  { id: 2, playerId: 2, name: "Bob", scoreAverage: 40.0, gamesPlayed: 5 },
];

function renderPage() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <StatisticsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

let fetchStub: ReturnType<typeof createFetchStub>;
let usePlayerStatsMock: ReturnType<typeof vi.spyOn>;

async function givenStats({
  loading,
  error,
  stats,
  total,
}: {
  loading: boolean;
  error: string | null;
  stats: Array<PlayerProps>;
  total: number;
  retry: () => void;
}): Promise<void> {
  const key = statsQueries.players(INITIAL_PLAYER_STATS_PARAMS).queryKey;

  if (stats.length > 0 || (!loading && error === null)) {
    fetchStub.respond("GET", "/api/players/stats?limit=10&offset=0&sort=name%3Aasc", {
      body: {
        limit: 10,
        offset: 0,
        total,
        items: stats.map(({ playerId, name, scoreAverage, gamesPlayed }) => ({
          playerId,
          name,
          scoreAverage,
          gamesPlayed,
        })),
      },
    });
    await queryClient.query(statsQueries.players(INITIAL_PLAYER_STATS_PARAMS));
  }

  if (loading) {
    void queryClient.invalidateQueries({ queryKey: key, refetchType: "none" });
    fetchStub.respond(
      "GET",
      "/api/players/stats?limit=10&offset=0&sort=name%3Aasc",
      () => new Promise(() => {}),
    );
  } else if (error !== null) {
    fetchStub.respond("GET", "/api/players/stats?limit=10&offset=0&sort=name%3Aasc", () =>
      Promise.reject(new Error("network")),
    );
  }
}

describe("StatisticsPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    usePlayerStatsMock = vi.spyOn(playerStats, "usePlayerStats");
  });

  it("should render empty page without error when data is being fetched", async () => {
    await givenStats({
      loading: true,
      error: null,
      stats: [],
      total: 0,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/no player statistics/i)).toBeNull();
  });

  it("should render player list when data loads successfully", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("should keep rendering the current player list while the next query is loading", async () => {
    await givenStats({
      loading: true,
      error: null,
      stats: PLAYERS,
      total: 20,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("should render error message when hook reports a failure", async () => {
    await givenStats({
      loading: false,
      error: "Could not load player statistics",
      stats: [],
      total: 0,
      retry: vi.fn(),
    });

    renderPage();
    await settleQueries(queryClient);

    expect(await screen.findByText("Could not load player statistics")).toBeTruthy();
  });

  it("should render retry button when hook reports a failure", async () => {
    await givenStats({
      loading: false,
      error: "Could not load player statistics",
      stats: [],
      total: 0,
      retry: vi.fn(),
    });

    renderPage();
    await settleQueries(queryClient);

    expect(await screen.findByRole("button", { name: /retry/i })).toBeTruthy();
  });

  it("should call retry when retry button is clicked", async () => {
    await givenStats({
      loading: false,
      error: "Could not load player statistics",
      stats: [],
      total: 0,
      retry: vi.fn(),
    });

    renderPage();
    await settleQueries(queryClient);

    fireEvent.click(await screen.findByRole("button", { name: /retry/i }));

    await waitFor(() => expect(fetchStub.requests).toHaveLength(2));
  });

  it("should render empty state message when stats list is empty and no error", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: [],
      total: 0,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.getByText(/no player statistics/i)).toBeTruthy();
  });

  it("should not show error or loading state when data is present", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
  });

  it("should display pagination with correct page info", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 25,
      retry: vi.fn(),
    });

    renderPage();

    // Page 1 of 3 (25 items, limit=10)
    expect(screen.getByText(/page 1 of/i)).toBeTruthy();
  });

  it("should update pagination state when moving between pages", async () => {
    await givenStats({ loading: false, error: null, stats: PLAYERS, total: 25, retry: vi.fn() });
    fetchStub.respond("GET", "/api/players/stats?limit=10&offset=10&sort=name%3Aasc", {
      body: {
        limit: 10,
        offset: 10,
        total: 25,
        items: [{ playerId: 3, name: "Carol", scoreAverage: 62.1, gamesPlayed: 8 }],
      },
    });
    await queryClient.query(statsQueries.players({ limit: 10, offset: 10, sortParam: "name:asc" }));

    renderPage();

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith({
      limit: 10,
      offset: 0,
      sortParam: "name:asc",
    });
    expect(screen.getByText("Alice")).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: /next/i }));

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith({
      limit: 10,
      offset: 10,
      sortParam: "name:asc",
    });
    expect(screen.getByText("Carol")).toBeTruthy();
    expect(screen.getByText(/page 2 of/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: /previous/i }));

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith({
      limit: 10,
      offset: 0,
      sortParam: "name:asc",
    });
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText(/page 1 of/i)).toBeTruthy();
  });

  it("should first request the params the route warmup prefetches", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith(INITIAL_PLAYER_STATS_PARAMS);
  });

  it("should request the average order in score mode", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    fetchStub.respond(
      "GET",
      "/api/players/stats?limit=10&offset=0&sort=average%3Adesc",
      () => new Promise(() => {}),
    );
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Score" }));

    expect(usePlayerStatsMock).toHaveBeenLastCalledWith({
      limit: 10,
      offset: 0,
      sortParam: "average:desc",
    });
  });

  it("should render rows in the order the server returned them in alphabetical mode", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: [
        { id: 2, playerId: 2, name: "Zoe", scoreAverage: 40.0, gamesPlayed: 5 },
        { id: 1, playerId: 1, name: "adam", scoreAverage: 55.5, gamesPlayed: 10 },
      ],
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    const zoe = screen.getByText("Zoe");
    const adam = screen.getByText("adam");
    expect(zoe.compareDocumentPosition(adam) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("should display player score average", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: [{ id: 1, playerId: 1, name: "Alice", scoreAverage: 55.5, gamesPlayed: 10 }],
      total: 1,
      retry: vi.fn(),
    });

    renderPage();

    const average = screen.getByRole("group", { name: "three-dart average" });
    expect(average.textContent).toBe("Ø AVG55.50");
    expect(screen.getByText("10")).toBeTruthy();
  });

  it("should show each player's avatar left of the name", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();

    const avatars = screen.getAllByRole("presentation");
    expect(avatars.map((image) => image.getAttribute("src"))).toEqual([
      "/api/player/1/avatar",
      "/api/player/2/avatar",
    ]);
    const [aliceAvatar, bobAvatar] = avatars;

    if (aliceAvatar === undefined || bobAvatar === undefined) {
      throw new Error("avatar missing");
    }

    const alice = screen.getByText("Alice");
    expect(
      aliceAvatar.compareDocumentPosition(alice) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      alice.compareDocumentPosition(bobAvatar) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("should show the user icon in the same circle when an avatar fails to load", async () => {
    await givenStats({
      loading: false,
      error: null,
      stats: PLAYERS,
      total: 2,
      retry: vi.fn(),
    });

    renderPage();
    const [aliceAvatar] = screen.getAllByRole("presentation");

    if (aliceAvatar === undefined) {
      throw new Error("avatar missing");
    }

    const circle = aliceAvatar.parentElement;

    fireEvent.error(aliceAvatar);

    const avatars = screen.getAllByRole("presentation");
    expect(avatars.map((image) => image.getAttribute("src"))).toEqual([
      userIcon,
      "/api/player/2/avatar",
    ]);
    expect(avatars[0]?.parentElement).toBe(circle);
  });
});
