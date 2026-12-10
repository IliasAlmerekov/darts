// @vitest-environment jsdom
import { startTransition, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRegistrationPage } from "./useRegistrationPage";
import { ROUTES } from "@/lib/router/routes";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import * as authApi from "@/shared/api/auth";
import type { AuthenticatedUser } from "@/shared/api/auth";
import { authQueries } from "@/shared/query/auth.queries";
import { queryClient } from "@/shared/query/queryClient";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import { $currentGameId, setCurrentGameId } from "@/shared/store";

let router: ReturnType<typeof createMemoryRouter>;
let fetchStub: ReturnType<typeof createFetchStub>;
let registerUserMock: ReturnType<typeof vi.spyOn>;
let logError: ReturnType<typeof vi.spyOn>;

const AUTH_KEY = authQueries.me().queryKey;

const player: AuthenticatedUser = {
  success: true,
  roles: ["ROLE_PLAYER"],
  id: 1,
  username: "a",
  redirect: "/playerprofile",
};

const joinedPlayer: AuthenticatedUser = {
  success: true,
  roles: ["ROLE_PLAYER"],
  id: 23,
  username: "Ton Eighty",
  redirect: "/joined",
  gameId: 42,
};

function wrapper({ children }: { children: ReactNode }): React.JSX.Element {
  router = createMemoryRouter([{ path: "*", element: children }], {
    initialEntries: ["/register"],
  });

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

function renderRegistrationPage(): { current: ReturnType<typeof useRegistrationPage> } {
  return renderHook(() => useRegistrationPage(), { wrapper }).result;
}

async function register(
  username = "john",
  email = "john@example.com",
  password = "Password123!",
): Promise<{ current: ReturnType<typeof useRegistrationPage> }> {
  const result = renderRegistrationPage();

  const formData = new FormData();
  formData.set("username", username);
  formData.set("email", email);
  formData.set("password", password);

  await act(async () => {
    startTransition(() => {
      result.current.formAction(formData);
    });
  });

  return result;
}

describe("useRegistrationPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    registerUserMock = vi.spyOn(authApi, "registerUser");
    logError = vi.spyOn(clientLogger, "error").mockImplementation(() => {});
    queryClient.clear();
    setCurrentGameId(null);
    // The session check has finished and found no login.
    queryClient.setQueryData(AUTH_KEY, null);
  });

  it("should show the form to a guest", () => {
    const result = renderRegistrationPage();

    expect(result.current.screen).toEqual({ type: "form" });
  });

  it("should show the login check while the session check runs", () => {
    queryClient.clear();
    fetchStub.respond("GET", "/api/login/success", () => new Promise(() => {}));

    const result = renderRegistrationPage();

    expect(result.current.screen).toEqual({ type: "checking" });
    expect(router.state.location.pathname).toBe("/register");
  });

  // The one redirect case here: the page hook redirects through useAuthRedirect. Every
  // destination lives in the table of src/shared/query/postAuth.test.ts.
  it("should show the login check to a remembered user and send them away", async () => {
    queryClient.setQueryData(AUTH_KEY, joinedPlayer);

    const result = renderRegistrationPage();

    expect(result.current.screen).toEqual({ type: "checking" });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(ROUTES.joined);
    });
  });

  it("should show the joining state after a registration without invitation error", async () => {
    fetchStub.respond("POST", "/api/register", { body: { ...joinedPlayer } });

    const result = await register();

    expect(result.current.screen).toEqual({ type: "joining" });
  });

  it.each([
    ["GAME_ALREADY_STARTED", "This game has already started"],
    ["GAME_ROOM_FULL", "This game is full"],
    ["GAME_NOT_FOUND", "This game no longer exists"],
    ["GAME_JOIN_NOT_ALLOWED", "This game can no longer be joined"],
  ])("should show the invitation error screen for %s", async (code, message) => {
    fetchStub.respond("POST", "/api/register", { body: { ...player, invitationError: code } });

    const result = await register();

    expect(result.current.screen).toEqual({ type: "invitation-error", message });
  });

  it("should drop the handled invitation error on Go to player profile", async () => {
    fetchStub.respond("POST", "/api/register", {
      body: { ...player, invitationError: "GAME_ROOM_FULL" },
    });
    const result = await register();

    act(() => result.current.goToPlayerProfile());

    expect(queryClient.getQueryData(AUTH_KEY)).toEqual({
      ...player,
      redirect: ROUTES.playerProfile,
    });
  });

  it("should show the invitation error screen after a reload from the cached session user", () => {
    const rejected: AuthenticatedUser = { ...player, invitationError: "GAME_ROOM_FULL" };
    queryClient.setQueryData(AUTH_KEY, rejected);

    const result = renderRegistrationPage();

    expect(result.current.screen).toEqual({
      type: "invitation-error",
      message: "This game is full",
    });
    expect(router.state.location.pathname).toBe("/register");
  });

  it("shows the violation texts when registration fails with REQUEST_VALIDATION_FAILED", async () => {
    fetchStub.respond("POST", "/api/register", {
      status: 422,
      body: {
        success: false,
        error: "REQUEST_VALIDATION_FAILED",
        message: "The request body failed validation.",
        violations: [
          { field: "email", code: "INVALID_EMAIL", message: "Please enter a valid email address" },
          { field: "plainPassword", code: "TOO_SHORT", message: "Too short." },
        ],
      },
    });

    const result = await register("john", "invalid-email", "123");

    expect(registerUserMock).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBe(
      "Please enter a valid email address.\nPassword must be at least 6 characters.",
    );
    expect(result.current.values).toEqual({
      username: "john",
      email: "invalid-email",
      password: "123",
    });
    expect(result.current.screen).toEqual({ type: "form" });
    // `registerUser` logs its own failures.
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith("auth.registration.failed", expect.anything());
  });

  it("should store the game id and cache the user when registration joins a game", async () => {
    fetchStub.respond("POST", "/api/register", { body: { ...joinedPlayer } });

    await register();

    expect($currentGameId.get()).toBe(42);
    expect(queryClient.getQueryData(AUTH_KEY)).toEqual(joinedPlayer);
  });

  it("should keep the registered user when a pending session check answers late with no user", async () => {
    queryClient.clear();
    let answerSessionCheck: (response: Response) => void = () => {};

    fetchStub.respond(
      "GET",
      "/api/login/success",
      () =>
        new Promise((resolve) => {
          answerSessionCheck = resolve;
        }),
    );
    const sessionCheck = queryClient.query(authQueries.me()).catch(() => undefined);
    fetchStub.respond("POST", "/api/register", { body: { ...joinedPlayer } });

    await register();
    answerSessionCheck(createMockResponse({ status: 401 }));
    await sessionCheck;

    expect(queryClient.getQueryData(AUTH_KEY)).toEqual(joinedPlayer);
  });
});
