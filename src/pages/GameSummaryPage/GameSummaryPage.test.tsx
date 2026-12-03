// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { gameQueries } from "@/shared/query/game.queries";
import { queryClient } from "@/shared/query/queryClient";
import { createFetchStub } from "@/test/fetchStub";
import styles from "./GameSummaryPage.module.css";
import GameSummaryPage from ".";

function renderPage(): ReturnType<typeof render> {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/summary/42"]}>
        <Routes>
          <Route path="/summary/:id" element={<GameSummaryPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("GameSummaryPage", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;

  beforeEach(() => {
    queryClient.clear();
    queryClient.setQueryData(gameQueries.finished(42).queryKey, []);
    queryClient.setQueryData(gameQueries.tablet().queryKey, {
      game: { id: 50, status: "started" },
      lastFinishedGameId: 42,
    });
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
  });

  it("should render action buttons in one summary actions container when page is loaded", () => {
    renderPage();
    const playAgainButton = screen.getByRole("button", { name: "Play Again" });
    const backToStartButton = screen.getByRole("button", { name: "Back To Start" });
    const actionsContainer = playAgainButton.closest(`.${styles.summaryActions}`);
    expect(actionsContainer).not.toBeNull();
    expect(backToStartButton.closest(`.${styles.summaryActions}`)).toBe(actionsContainer);
    expect(playAgainButton.closest(`.${styles.playAgainWrap}`)).not.toBeNull();
    expect(backToStartButton.closest(`.${styles.backToStartWrap}`)).not.toBeNull();
  });

  it("should not render confetti canvas when page is loaded", () => {
    const { container } = renderPage();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("should render error panel when summary hook reports an error", async () => {
    queryClient.removeQueries({ queryKey: gameQueries.finished(42).queryKey });
    fetchStub.respond("GET", "/api/game/42/finished", { status: 500 });
    renderPage();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Summary action failed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("should show the locked game message without Retry while the page moves away", async () => {
    fetchStub.respond("POST", "/api/room/42/rematch", {
      status: 409,
      body: { error: "GAME_NOT_NEWEST" },
    });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Back To Start" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("This game can no longer be changed.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("should disable every summary action while one is pending", async () => {
    fetchStub.respond("POST", "/api/room/42/rematch", () => new Promise(() => {}));
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Back To Start" }));

    for (const name of ["Return to game", "Play Again", "Back To Start"]) {
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
    }
  });

  it("should enable every summary action when none is pending", () => {
    renderPage();

    for (const name of ["Return to game", "Play Again", "Back To Start"]) {
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(false);
    }
  });
});
