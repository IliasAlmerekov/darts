// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "@/shared/query/queryClient";
import { buildAuthenticatedPlayer } from "@/shared/types/player.test-support";
import { createFetchStub } from "@/test/fetchStub";
import LoginPage from "./index";

function renderPage(): void {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/playerprofile" element={<div>Player profile</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("LoginPage", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;

  beforeEach(() => {
    queryClient.clear();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
  });

  it("shows only the login check while the auth check runs", () => {
    fetchStub.respond("GET", "/api/login/success", () => new Promise(() => {}));
    renderPage();
    expect(screen.getByRole("status").textContent).toContain("Checking your login…");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByTestId("login-form")).toBeNull();
  });

  it("shows the login form when nobody is logged in", async () => {
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    renderPage();
    expect(await screen.findByTestId("login-form")).toBeTruthy();
    expect(screen.queryByText("Checking your login…")).toBeNull();
  });

  it("shows the invitation error with a button to the player profile", async () => {
    fetchStub.respond("GET", "/api/login/success", {
      body: buildAuthenticatedPlayer({ invitationError: "GAME_ALREADY_STARTED" }),
    });
    renderPage();
    expect(
      await screen.findByRole("heading", { name: "This game has already started" }),
    ).toBeTruthy();
    expect(screen.queryByTestId("login-form")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Go to my profile" }));
    expect(await screen.findByText("Player profile")).toBeTruthy();
  });
});
