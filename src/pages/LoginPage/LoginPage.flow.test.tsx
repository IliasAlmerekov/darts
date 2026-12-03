// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "./index";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { ROUTES } from "@/lib/router/routes";
import { queryClient } from "@/shared/query/queryClient";
import { $currentGameId, setCurrentGameId } from "@/shared/store";

let fetchStub: ReturnType<typeof createFetchStub>;

const invalidCredentials = () =>
  createMockResponse({
    status: 401,
    headers: { "content-type": "application/json" },
    body: { success: false, error: "LOGIN_INVALID_CREDENTIALS", message: "Invalid credentials." },
  });

const loggedInPlayer = {
  success: true,
  roles: ["ROLE_PLAYER"],
  id: 23,
  username: "Ton Eighty",
  redirect: "http://localhost:3000/joined",
};

function renderLoginRoute(): void {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[ROUTES.login]}>
        <Routes>
          <Route path={ROUTES.login} element={<LoginPage />} />
          <Route path={ROUTES.joined} element={<h1>Waiting room</h1>} />
          <Route
            path={ROUTES.playerProfile}
            element={
              <>
                <h1>Player profile</h1>
                <Link to={ROUTES.login}>Open login</Link>
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function submitLoginForm(): Promise<void> {
  fireEvent.change(await screen.findByLabelText(/email/i), {
    target: { value: "player@test.com" },
  });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "secret" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("LoginPage form login", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    setCurrentGameId(null);
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
  });

  it("stores the joined game and opens the Waiting room", async () => {
    fetchStub.respond("POST", "/api/login", { body: { ...loggedInPlayer, gameId: 42 } });

    renderLoginRoute();
    await submitLoginForm();

    expect(await screen.findByRole("heading", { name: "Waiting room" })).toBeTruthy();
    expect($currentGameId.get()).toBe(42);
  });

  it("shows why the invitation failed and offers the player profile", async () => {
    fetchStub.respond("POST", "/api/login", {
      body: {
        ...loggedInPlayer,
        invitationError: "GAME_ALREADY_STARTED",
      },
    });

    renderLoginRoute();
    await submitLoginForm();

    expect(
      await screen.findByRole("heading", { name: "This game has already started" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Go to my profile" }));

    expect(await screen.findByRole("heading", { name: "Player profile" })).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "Open login" }));

    expect(await screen.findByRole("heading", { name: "Player profile" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "This game has already started" })).toBeNull();
  });

  it("shows the mapped error and keeps the typed values after a failed login", async () => {
    fetchStub.respond("POST", "/api/login", () => Promise.resolve(invalidCredentials()));

    renderLoginRoute();
    await submitLoginForm();

    expect((await screen.findByRole("alert")).textContent).toBe("Incorrect email or password.");
    expect(screen.getByLabelText<HTMLInputElement>(/email/i).value).toBe("player@test.com");
    expect(screen.getByLabelText<HTMLInputElement>(/^password/i).value).toBe("secret");
  });

  it("disables the fields and the button while the login request runs", async () => {
    let failLogin: (response: Response) => void = () => undefined;
    fetchStub.respond(
      "POST",
      "/api/login",
      () =>
        new Promise((resolve) => {
          failLogin = resolve;
        }),
    );

    renderLoginRoute();
    await submitLoginForm();

    const button = await screen.findByRole("button", { name: "Signing in..." });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>(/email/i).disabled).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>(/^password/i).disabled).toBe(true);

    failLogin(invalidCredentials());

    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>(/email/i).disabled).toBe(false);
    });
  });

  it("hides the previous error while the next login request runs", async () => {
    const login = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(invalidCredentials())
      .mockReturnValueOnce(new Promise(() => {}));

    fetchStub.respond("POST", "/api/login", login);

    renderLoginRoute();
    await submitLoginForm();
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("button", { name: "Signing in..." })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
