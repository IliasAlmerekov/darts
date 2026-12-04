// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFetchStub } from "@/test/fetchStub";
import { createQueryClient } from "@/shared/query/queryClient";
import { settleQueries } from "@/test/settleQueries";
import AdminLayoutRoute from "./AdminLayoutRoute";

function renderStatistics(): QueryClient {
  const client = createQueryClient();

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/statistics"]}>
        <Routes>
          <Route element={<AdminLayoutRoute />}>
            <Route path="/statistics" element={<div>Statistics Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return client;
}

describe("AdminLayoutRoute", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;

  beforeEach(() => {
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
  });

  it("should render the outlet and link the tabs to the tablet game it reads", async () => {
    fetchStub.respond("GET", "/api/tablet/game", {
      body: {
        game: { id: 42, status: "lobby" },
        lastFinishedGameId: null,
      },
    });

    const client = renderStatistics();
    await settleQueries(client);

    expect(screen.getByText("Statistics Page")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Game" }).getAttribute("href")).toBe("/start/42");
    });
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe(
      "/settings/42",
    );
  });

  it("should link the tabs to the bare pages while the tablet game is unknown", () => {
    fetchStub.respond("GET", "/api/tablet/game", () => new Promise(() => {}));

    renderStatistics();

    expect(screen.getByRole("link", { name: "Game" }).getAttribute("href")).toBe("/start");
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings");
  });
});
