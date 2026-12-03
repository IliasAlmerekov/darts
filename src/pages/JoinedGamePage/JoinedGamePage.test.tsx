// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import type { AuthenticatedUser } from "@/shared/api/auth";
import type { GameSeatResponse } from "@/shared/api/player";
import type { CurrentGame } from "@/lib/player/currentGame";
import { ApiError, NetworkError, UnauthorizedError } from "@/shared/api";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import { ROUTES } from "@/lib/router/routes";
import { authQueries } from "@/shared/query/auth.queries";
import { createQueryClient } from "@/shared/query/queryClient";
import { CURRENT_GAME_POLL_INTERVAL_MS } from "@/shared/query/player.queries";
import { $currentGameId, $invitation, setCurrentGameId, setInvitation } from "@/shared/store";
import JoinedGamePage from "./index";

import * as authApi from "@/shared/api/auth";
import * as playerApi from "@/shared/api/player";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";

const currentGameResponse = vi.fn<() => Promise<CurrentGame>>();
const seatResponse = vi.fn<typeof playerApi.getPlayerGameSeat>();
const authenticatedUserResponse = vi.fn<typeof authApi.getAuthenticatedUser>();
const logoutResponse = vi.fn<() => Promise<void>>();
let getCurrentGame: ReturnType<typeof vi.spyOn>;
let getPlayerGameSeat: ReturnType<typeof vi.spyOn>;
let logout: ReturnType<typeof vi.spyOn>;
let initialUser: AuthenticatedUser | null = null;

const lobby = (gameId: number): CurrentGame => ({ kind: "lobby", gameId });
const started = (gameId: number): CurrentGame => ({ kind: "started", gameId });
const noCurrentGame: CurrentGame = { kind: "none" };

const seat = (status: GameSeatResponse["status"], seated: boolean): GameSeatResponse => ({
  gameId: 42,
  status,
  seated,
});

function buildAuthenticatedUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    success: true,
    roles: ["ROLE_PLAYER"],
    id: 1,
    redirect: "/",
    ...overrides,
  };
}

/** Answers the current-game requests in order; the last answer repeats. */
function respondWithCurrentGames(
  ...responses: [CurrentGame | Error, ...Array<CurrentGame | Error>]
): void {
  let call = 0;
  currentGameResponse.mockImplementation(() => {
    const response = responses[Math.min(call, responses.length - 1)] ?? responses[0];
    call += 1;

    return response instanceof Error ? Promise.reject(response) : Promise.resolve(response);
  });
}

interface RenderedPage {
  unmount: () => void;
  router: ReturnType<typeof createMemoryRouter>;
}

function renderPage(): RenderedPage {
  const router = createMemoryRouter(
    [
      { path: ROUTES.login, element: <p>Login form</p> },
      { path: ROUTES.playerProfile, element: <p>Player profile</p> },
      { path: ROUTES.joined, element: <JoinedGamePage /> },
    ],
    { initialEntries: [ROUTES.joined] },
  );

  const client = createQueryClient();
  client.setQueryData(authQueries.me().queryKey, initialUser);

  const { unmount } = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return { unmount, router };
}

// Lets the first current-game answer reach React inside act(), so a test that checks only
// the first render does not end while that update is still on its way.
async function settleFirstAnswer(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

async function advancePolling(times = 1): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(CURRENT_GAME_POLL_INTERVAL_MS * times);
    // Query results reach React through zero-delay timeouts; this one runs after them.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

describe("JoinedGamePage", () => {
  beforeEach(() => {
    // Only the poll interval and the clock are fake, so polling moves only when a test
    // advances it. Zero-delay timers stay real for React and Testing Library.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    setInvitation(null);
    setCurrentGameId(null);
    vi.restoreAllMocks();
    currentGameResponse.mockReset();
    seatResponse.mockReset().mockResolvedValue(seat("lobby", false));
    authenticatedUserResponse.mockReset().mockResolvedValue(null);
    logoutResponse.mockReset().mockResolvedValue(undefined);
    initialUser = null;
    getCurrentGame = vi.spyOn(playerApi, "getCurrentGame");
    getPlayerGameSeat = vi.spyOn(playerApi, "getPlayerGameSeat");
    logout = vi.spyOn(authApi, "logout");
    vi.spyOn(clientLogger, "error").mockImplementation(() => {});
    const fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);

    async function response<T>(action: () => Promise<T>): Promise<Response> {
      try {
        return createMockResponse({
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(await action()),
        });
      } catch (error) {
        if (error instanceof ApiError && error.status > 0) {
          return createMockResponse({
            status: error.status,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(error.data),
          });
        }

        throw error;
      }
    }

    fetchStub.respond("GET", "/api/player/current-game", () =>
      response(async () => {
        const game = await currentGameResponse();

        return game.kind === "none"
          ? { gameId: null, status: null }
          : { gameId: game.gameId, status: game.kind };
      }),
    );
    fetchStub.respond("GET", "/api/player/games/42/seat", () => response(() => seatResponse(42)));
    fetchStub.respond("GET", "/api/login/success", () =>
      response(async () => {
        const user = await authenticatedUserResponse();

        if (user === null) {
          throw new UnauthorizedError();
        }

        return user;
      }),
    );
    fetchStub.respond("POST", "/api/logout", async () => {
      await logoutResponse();

      return createMockResponse({ status: 204 });
    });
    respondWithCurrentGames(lobby(42));
  });

  afterEach(() => {
    vi.useRealTimers();
    onlineManager.setOnline(true);
  });

  it("should render the page title", async () => {
    renderPage();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Joined game");

    await settleFirstAnswer();
  });

  it("should show generic welcome when user is null", async () => {
    renderPage();

    expect(screen.getByText("Welcome!")).toBeTruthy();

    await settleFirstAnswer();
  });

  it("should show username in welcome message when user is authenticated", async () => {
    initialUser = buildAuthenticatedUser({ username: "Alice" });

    renderPage();

    expect(screen.getByText("Welcome, Alice!")).toBeTruthy();

    await settleFirstAnswer();
  });

  it("should show the spinner until the first answer arrives", async () => {
    currentGameResponse.mockReturnValue(new Promise(() => {}));
    renderPage();

    expect(screen.getByRole("status").textContent).toContain("Waiting for the game to start...");
    expect(screen.queryByText(/Game #/)).toBeNull();
    expect(screen.queryByText("The game has started")).toBeNull();
    expect(screen.getByRole("link", { name: "My profile" })).toBeTruthy();
  });

  it("should wait in the lobby and ask for the current game every 3 seconds", async () => {
    renderPage();

    expect(await screen.findByText("Game #42")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Waiting for the game to start...");
    expect(getCurrentGame).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "My profile" })).toBeTruthy();

    await advancePolling(2);

    expect(getCurrentGame).toHaveBeenCalledTimes(3);
    expect(screen.getByText("Game #42")).toBeTruthy();
  });

  it("should show the start and stop polling when the game starts while waiting", async () => {
    respondWithCurrentGames(lobby(42), started(42));
    renderPage();
    await screen.findByText("Game #42");

    await advancePolling();

    const status = screen.getByRole("status");
    expect(status.textContent).toContain("The game has started");
    expect(status.textContent).toContain("Follow your score on the tablet");
    expect(screen.queryByText("Waiting for the game to start...")).toBeNull();

    await advancePolling(3);

    expect(getCurrentGame).toHaveBeenCalledTimes(2);
  });

  it("should show the start without polling when the game has already started on load", async () => {
    respondWithCurrentGames(started(42));
    renderPage();

    expect(await screen.findByText("The game has started")).toBeTruthy();
    expect(screen.getByText("Game #42")).toBeTruthy();
    expect(screen.getByRole("link", { name: "My profile" })).toBeTruthy();

    await advancePolling(2);

    expect(getCurrentGame).toHaveBeenCalledTimes(1);
  });

  it("should tell a removed player and clear the current game when the game is gone", async () => {
    setCurrentGameId(42);
    respondWithCurrentGames(lobby(42), noCurrentGame);
    renderPage();
    await screen.findByText("Game #42");

    await advancePolling();

    expect(await screen.findByText("You are no longer in this game")).toBeTruthy();
    expect(getPlayerGameSeat).toHaveBeenCalledWith(42, expect.any(AbortSignal));
    expect(screen.queryByText("Game #42")).toBeNull();
    expect(screen.queryByRole("link", { name: "My profile" })).toBeNull();
    expect($currentGameId.get()).toBeNull();

    await advancePolling(2);
    expect(getCurrentGame).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Go to my profile" }));

    expect(await screen.findByText("Player profile")).toBeTruthy();
  });

  it("should open the player profile from the profile link and come back on browser back", async () => {
    const { router } = renderPage();
    await screen.findByText("Game #42");

    const link = screen.getByRole("link", { name: "My profile" });
    expect(link.getAttribute("href")).toBe(ROUTES.playerProfile);
    expect(link.getAttribute("title")).toBe("My profile");

    fireEvent.click(link);

    expect(await screen.findByText("Player profile")).toBeTruthy();

    await act(() => router.navigate(-1));

    expect(await screen.findByText("Game #42")).toBeTruthy();
    expect(router.state.location.pathname).toBe(ROUTES.joined);
  });

  it("should open the player profile when there is no current game on load", async () => {
    respondWithCurrentGames(noCurrentGame);
    renderPage();

    expect(await screen.findByText("Player profile")).toBeTruthy();
    expect(screen.queryByText("You are no longer in this game")).toBeNull();
    expect(getPlayerGameSeat).not.toHaveBeenCalled();
  });

  it("should tell a player removed while on the profile once they come back", async () => {
    const { router } = renderPage();
    await screen.findByText("Game #42");
    fireEvent.click(screen.getByRole("link", { name: "My profile" }));
    await screen.findByText("Player profile");

    respondWithCurrentGames(noCurrentGame);
    await act(() => router.navigate(-1));

    expect(await screen.findByText("You are no longer in this game")).toBeTruthy();
    expect(router.state.location.pathname).toBe(ROUTES.joined);
    expect(screen.queryByRole("link", { name: "My profile" })).toBeNull();
    expect(getPlayerGameSeat).toHaveBeenCalledWith(42, expect.any(AbortSignal));
  });

  it("should tell a removed player on a cold load after a session check without a game", async () => {
    setCurrentGameId(42);
    // The protected route runs the session check before the Waiting room mounts. The
    // session answer of a removed player carries no game id.
    authenticatedUserResponse.mockResolvedValueOnce(
      buildAuthenticatedUser({ redirect: "/playerprofile" }),
    );
    await createQueryClient().query(authQueries.me());
    respondWithCurrentGames(noCurrentGame);
    seatResponse.mockResolvedValue(seat("lobby", false));
    renderPage();

    expect(await screen.findByText("You are no longer in this game")).toBeTruthy();
    expect(getPlayerGameSeat).toHaveBeenCalledWith(42, expect.any(AbortSignal));
  });

  it.each([
    ["the lobby", seat("lobby", false)],
    ["the started game", seat("started", false)],
  ])("should tell a player who lost the seat in %s on load", async (_case, answer) => {
    setCurrentGameId(42);
    respondWithCurrentGames(noCurrentGame);
    seatResponse.mockResolvedValue(answer);
    renderPage();

    expect(await screen.findByText("You are no longer in this game")).toBeTruthy();
  });

  it.each([
    ["the player still holds a seat in the lobby", () => Promise.resolve(seat("lobby", true))],
    ["the player still holds a seat in the game", () => Promise.resolve(seat("started", true))],
    ["the game has finished", () => Promise.resolve(seat("finished", true))],
    ["the game was aborted", () => Promise.resolve(seat("aborted", true))],
    [
      "the finished game no longer seats the player",
      () => Promise.resolve(seat("finished", false)),
    ],
    [
      "the game is not found",
      () => Promise.reject(new ApiError("Game not found", { status: 404 })),
    ],
    ["the lookup fails", () => Promise.reject(new NetworkError("Failed to fetch"))],
  ])("should open the player profile without a removal when %s", async (_case, answer) => {
    setCurrentGameId(42);
    respondWithCurrentGames(noCurrentGame);
    seatResponse.mockImplementation(answer);
    renderPage();

    expect(await screen.findByText("Player profile")).toBeTruthy();
    expect(screen.queryByText("You are no longer in this game")).toBeNull();
    expect(getPlayerGameSeat).toHaveBeenCalledWith(42, expect.any(AbortSignal));
  });

  it("should log a seat lookup that fails for an unexpected reason", async () => {
    const serverError = new ApiError("Server error", { status: 500 });
    setCurrentGameId(42);
    respondWithCurrentGames(noCurrentGame);
    seatResponse.mockRejectedValue(serverError);
    renderPage();

    expect(await screen.findByText("Player profile")).toBeTruthy();
    expect(clientLogger.error).toHaveBeenCalledWith("player.game-seat.fetch.failed", {
      error: expect.objectContaining({ status: serverError.status }),
    });
  });

  it.each([
    ["an unknown game", new ApiError("Game not found", { status: 404 })],
    ["a lost connection", new NetworkError("Failed to fetch")],
    ["an expired session", new UnauthorizedError("Unauthorized")],
  ])("should not log a seat lookup that fails with %s", async (_case, error) => {
    setCurrentGameId(42);
    respondWithCurrentGames(noCurrentGame);
    seatResponse.mockRejectedValue(error);
    renderPage();

    expect(await screen.findByText("Player profile")).toBeTruthy();
    expect(clientLogger.error).not.toHaveBeenCalled();
  });

  it("should follow a changed game id and keep polling", async () => {
    setCurrentGameId(42);
    respondWithCurrentGames(lobby(42), lobby(43));
    renderPage();
    await screen.findByText("Game #42");

    await advancePolling();

    expect(await screen.findByText("Game #43")).toBeTruthy();
    expect(screen.queryByText("Game #42")).toBeNull();
    expect($currentGameId.get()).toBe(43);

    await advancePolling();

    expect(getCurrentGame).toHaveBeenCalledTimes(3);
  });

  it("should drop an invitation for another game when the server moves the player", async () => {
    setInvitation({ gameId: 42, invitationLink: "/invite/42" });
    respondWithCurrentGames(lobby(43));
    renderPage();

    await screen.findByText("Game #43");

    expect($invitation.get()).toBeNull();
    expect($currentGameId.get()).toBe(43);
  });

  it("should show the lost connection after 3 failed requests in a row and hide it on success", async () => {
    const failure = new NetworkError("Failed to fetch");
    respondWithCurrentGames(lobby(42), failure, failure, failure, lobby(42));
    renderPage();
    await screen.findByText("Game #42");

    await advancePolling(2);
    expect(screen.queryByText("Connection lost. Trying again…")).toBeNull();

    await advancePolling();
    expect(screen.getByRole("status").textContent).toContain("Connection lost. Trying again…");

    await advancePolling();
    expect(screen.queryByText("Connection lost. Trying again…")).toBeNull();
    expect(screen.getByText("Game #42")).toBeTruthy();
  });

  it("should show the lost connection while the phone is offline", async () => {
    const failure = new NetworkError("Failed to fetch");
    respondWithCurrentGames(lobby(42), failure);
    renderPage();
    await screen.findByText("Game #42");

    onlineManager.setOnline(false);
    await advancePolling(3);

    expect(getCurrentGame).toHaveBeenCalledTimes(4);
    expect(screen.getByRole("status").textContent).toContain("Connection lost. Trying again…");
  });

  it("should count failures again from zero after a success", async () => {
    const failure = new NetworkError("Failed to fetch");
    respondWithCurrentGames(failure, failure, lobby(42), failure, failure, lobby(42));
    renderPage();

    await advancePolling(4);

    expect(getCurrentGame).toHaveBeenCalledTimes(5);
    expect(screen.queryByText("Connection lost. Trying again…")).toBeNull();
  });

  it("should log a failed request that is not a lost connection", async () => {
    const serverError = new ApiError("Server error", { status: 500 });
    respondWithCurrentGames(serverError);
    renderPage();

    await advancePolling(0);

    expect(clientLogger.error).toHaveBeenCalledWith("player.current-game.fetch.failed", {
      error: expect.objectContaining({ status: serverError.status }),
    });
  });

  it.each<[string, Error]>([
    ["a lost connection", new NetworkError("Failed to fetch")],
    ["an expired session", new UnauthorizedError("Unauthorized")],
  ])("should not log %s", async (_case, error) => {
    respondWithCurrentGames(error);
    renderPage();

    await advancePolling(2);

    expect(getCurrentGame).toHaveBeenCalledTimes(3);
    expect(clientLogger.error).not.toHaveBeenCalled();
  });

  it("should stop polling when the page closes", async () => {
    const { unmount } = renderPage();
    await screen.findByText("Game #42");

    unmount();
    await advancePolling(2);

    expect(getCurrentGame).toHaveBeenCalledTimes(1);
  });

  it("should open the login page when the player logs out", async () => {
    logoutResponse.mockResolvedValueOnce(undefined);
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));

    expect(await screen.findByText("Login form")).toBeTruthy();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("should keep the Waiting room with an error and log out on Retry when logout fails", async () => {
    logoutResponse
      .mockRejectedValueOnce(new NetworkError("Failed to fetch"))
      .mockResolvedValueOnce(undefined);
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Login form")).toBeTruthy();
    expect(logout).toHaveBeenCalledTimes(2);
  });

  it("should show the logout error inside the Waiting room", async () => {
    logoutResponse.mockRejectedValueOnce(new NetworkError("Failed to fetch"));
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Joined game");
  });
});
