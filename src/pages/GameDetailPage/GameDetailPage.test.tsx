// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "@/lib/router/routes";
import { QueryClientWrapper } from "@/test/QueryClientWrapper";
import { createFetchStub } from "@/test/fetchStub";
import GameDetailPage from "./GameDetailPage";
import styles from "./GameDetailPage.module.css";

describe("GameDetailPage", () => {
  beforeEach(() => {
    const fetchStub = createFetchStub();
    fetchStub.respond("GET", "/api/game/42/finished", {
      body: {
        gameId: 42,
        winnerRoundsPlayed: 1,
        winnerRoundAverage: 60,
        finishedPlayers: [
          {
            playerId: 1,
            username: "Alice",
            position: 1,
            placement: 1,
            roundsPlayed: 1,
            roundAverage: 60,
          },
        ],
      },
    });
    vi.stubGlobal("fetch", fetchStub.fetch);
  });

  it("should render game details when hook returns data", async () => {
    const { container } = render(
      <QueryClientWrapper>
        <MemoryRouter initialEntries={["/details/42"]}>
          <Routes>
            <Route path="/details/:id" element={<GameDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientWrapper>,
    );

    const backLink = screen.getByRole("link", { name: "Back" });
    expect(screen.getByRole("heading", { name: "Game details" })).toBeTruthy();
    expect(backLink.getAttribute("href")).toBe(ROUTES.gamesOverview);
    expect(await screen.findByText("Alice")).toBeTruthy();
    expect(screen.getByText("WINNER")).toBeTruthy();
    const leaderboard = container.querySelector(`.${styles.playerboardList}`);
    expect(leaderboard).not.toBeNull();
    expect(leaderboard?.children).toHaveLength(0);
  });
});
