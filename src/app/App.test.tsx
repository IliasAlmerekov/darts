// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import App, { createAppRouter } from "./App";
import * as api from "@/shared/api";
import * as warmup from "@/app/routeWarmup";
import * as roomStore from "@/shared/store/game-session";
import * as gameStore from "@/shared/store/game-state";
import { queryClient } from "@/shared/query/queryClient";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import {
  buildAuthenticatedPlayer,
  buildPlayerPublicProfile,
} from "@/shared/types/player.test-support";
import {
  buildGameThrowsResponse,
  buildGameSettingsResponse,
} from "@/shared/types/game.test-support";
import { createFetchStub } from "@/test/fetchStub";
import { FakeEventSource } from "@/test/FakeEventSource";
import { settleRouter } from "@/test/settleRouter";
import "@/pages/JoinedGamePage";
import "@/pages/LoginPage";
import "@/pages/RegisterPage";
import "@/pages/StartPage/StartPage";
import "@/pages/GamePage";
import "@/pages/SettingsPage";
import "@/pages/StatisticsPage/StatisticsPage";
import "@/pages/PublicProfilePage";

class MockAudio {
  volume = 1;
  play = vi.fn().mockResolvedValue(undefined);
}

describe("App routing", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  let setHandler: MockInstance<typeof api.setUnauthorizedHandler>;
  let clearHandler: ReturnType<typeof vi.spyOn>;
  let warmRoutes: ReturnType<typeof vi.spyOn>;
  let prefetch: ReturnType<typeof vi.spyOn>;
  let resetRoom: ReturnType<typeof vi.spyOn>;
  let resetGame: ReturnType<typeof vi.spyOn>;

  const renderApp = async (statisticsElement?: React.ReactNode) => {
    const router = createAppRouter(statisticsElement);
    const result = render(<App router={router} />);
    await settleRouter(router);
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    return result;
  };

  const triggerUnauthorizedHandler = async () => {
    const handler = setHandler.mock.calls[0]?.[0];
    expect(handler).toBeTypeOf("function");
    await act(async () => {
      handler?.();
    });
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    roomStore.resetRoomStore();
    gameStore.resetGameStore();
    window.history.pushState({}, "", "/");
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal("Audio", MockAudio);
    vi.stubGlobal(
      "DOMMatrixReadOnly",
      class {
        m41 = 0;
        m42 = 0;
      },
    );
    vi.spyOn(clientLogger, "error").mockImplementation(() => {});
    vi.spyOn(clientLogger, "warn").mockImplementation(() => {});
    setHandler = vi.spyOn(api, "setUnauthorizedHandler");
    clearHandler = vi.spyOn(api, "clearUnauthorizedHandler");
    warmRoutes = vi.spyOn(warmup, "scheduleSelectiveRouteWarmUp");
    prefetch = vi.spyOn(warmup, "scheduleStatisticsPrefetch");
    resetRoom = vi.spyOn(roomStore, "resetRoomStore");
    resetGame = vi.spyOn(gameStore, "resetGameStore");
    fetchStub.respond("GET", "/api/login/success", {
      body: buildAuthenticatedPlayer({ roles: ["ROLE_ADMIN", "ROLE_PLAYER"] }),
    });
    fetchStub.respond("GET", "/api/tablet/game", {
      body: { game: null, lastFinishedGameId: null },
    });
    fetchStub.respond("GET", "/api/player/7/profile", { body: buildPlayerPublicProfile() });
    fetchStub.respond("GET", "/api/players/stats?limit=10&offset=0&sort=name%3Aasc", {
      body: { items: [], total: 0 },
    });
    fetchStub.respond("GET", "/api/game/42", {
      body: buildGameThrowsResponse({ id: 42, status: "lobby" }),
    });
    fetchStub.respond("GET", "/api/game/42/settings", {
      body: buildGameSettingsResponse({ gameId: 42 }),
    });
    fetchStub.respond("POST", "/api/invite/create/42", {
      body: { gameId: 42, invitationLink: "/join/42" },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("should render the login page when the current route is /", async () => {
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    await renderApp();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });
  it("should render the register page when the current route is /register", async () => {
    window.history.pushState({}, "", "/register");
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    await renderApp();
    expect(await screen.findByRole("heading", { name: "Create an account" })).toBeTruthy();
  });
  it("should render the start page when the current route is /start", async () => {
    window.history.pushState({}, "", "/start");
    await renderApp();
    expect(await screen.findAllByRole("button", { name: "Create Game" })).not.toHaveLength(0);
  });
  it("should send /start/:id to the start page of the tablet game", async () => {
    fetchStub.respond("GET", "/api/tablet/game", {
      body: { game: { id: 42, status: "lobby" }, lastFinishedGameId: null },
    });
    window.history.pushState({}, "", "/start/42");
    await renderApp();
    expect(await screen.findAllByRole("button", { name: "Start" })).not.toHaveLength(0);
  });
  it("should answer /start/<invalid id> with the not found page", async () => {
    window.history.pushState({}, "", "/start/game-42");
    await renderApp();
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
  });
  it("AC2: keeps admin navigation when the start loader returns 404", async () => {
    window.history.pushState({}, "", "/start/abc");
    await renderApp();
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Statistics" })).toBeTruthy();
  });
  it("AC3: keeps unauthorized navigation when the game loader returns 404", async () => {
    window.history.pushState({}, "", "/game/abc");
    await renderApp();
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
    expect(setHandler).toHaveBeenCalledTimes(1);
    expect(clearHandler).not.toHaveBeenCalled();
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    await triggerUnauthorizedHandler();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(window.history.state?.usr).toEqual({ from: "/game/abc" });
  });
  it.each(["/game/abc", "/playerprofile/abc"])(
    "redirects an unauthenticated user from %s when its loader rejects the id",
    async (path) => {
      window.history.pushState({}, "", path);
      fetchStub.respond("GET", "/api/login/success", { status: 401 });
      await renderApp();
      expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
      expect(window.history.state?.usr).toEqual({ from: path });
    },
  );
  it("redirects a player from an invalid admin game route to their profile", async () => {
    window.history.pushState({}, "", "/game/abc");
    fetchStub.respond("GET", "/api/login/success", {
      body: buildAuthenticatedPlayer({ roles: ["ROLE_PLAYER"] }),
    });
    fetchStub.respond("GET", "/api/player/profile", () => new Promise(() => {}));
    await renderApp();
    expect(window.location.pathname).toBe("/playerprofile");
  });
  it("redirects an admin from an invalid public profile route to start", async () => {
    window.history.pushState({}, "", "/playerprofile/abc");
    fetchStub.respond("GET", "/api/login/success", {
      body: buildAuthenticatedPlayer({ roles: ["ROLE_ADMIN"] }),
    });
    await renderApp();
    expect(await screen.findAllByRole("button", { name: "Create Game" })).not.toHaveLength(0);
    expect(window.location.pathname).toBe("/start");
  });
  it("AC2: keeps admin navigation when Statistics throws", async () => {
    function Throws(): never {
      throw new Error("Crash");
    }

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    window.history.pushState({}, "", "/statistics");
    await renderApp(<Throws />);
    expect(await screen.findByRole("link", { name: "Statistics" })).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(consoleError).toHaveBeenCalled();
  });
  it("should render the Public profile page when the current route is /playerprofile/:id", async () => {
    window.history.pushState({}, "", "/playerprofile/7");
    await renderApp();
    expect(await screen.findByRole("region", { name: "Player stats" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Statistics" })).toBeNull();
  });
  it("should render the admin layout route when the current route is an admin shell page", async () => {
    window.history.pushState({}, "", "/statistics");
    await renderApp();
    expect(await screen.findByRole("link", { name: "Statistics" })).toBeTruthy();
    expect(await screen.findByText("Playerstats")).toBeTruthy();
  });
  it("should render the settings page when the current route is /settings", async () => {
    window.history.pushState({}, "", "/settings");
    await renderApp();
    expect(await screen.findByRole("link", { name: "Statistics" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeTruthy();
  });
  it("should render the settings page when the current route is /settings/:id", async () => {
    fetchStub.respond("GET", "/api/tablet/game", {
      body: { game: { id: 42, status: "lobby" }, lastFinishedGameId: null },
    });
    window.history.pushState({}, "", "/settings/42");
    await renderApp();
    expect(await screen.findByRole("link", { name: "Statistics" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeTruthy();
  });
  it("should keep the admin layout visible when a nested lazy route suspends", async () => {
    const pending = new Promise<void>(() => {});

    function Suspends(): never {
      throw pending;
    }

    window.history.pushState({}, "", "/statistics");
    await renderApp(<Suspends />);
    expect(await screen.findByRole("link", { name: "Statistics" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading page" })).toBeTruthy();
  });
  it("should render the route error boundary when a nested admin route throws", async () => {
    function Throws(): never {
      throw new Error("Crash");
    }

    // React and React Router report the caught render error on console.error.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    window.history.pushState({}, "", "/statistics");
    await renderApp(<Throws />);
    expect(await screen.findByRole("link", { name: "Statistics" })).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("Something went wrong")).toBeTruthy();
    expect(screen.getByText("Please try refreshing the page.")).toBeTruthy();
    expect(consoleError).toHaveBeenCalledWith(
      "React Router caught the following error during render",
      expect.objectContaining({ message: "Crash" }),
    );
  });
  it("should not render the admin layout route when the current route is an active game page", async () => {
    fetchStub.respond("GET", "/api/tablet/game", {
      body: { game: { id: 42, status: "started" }, lastFinishedGameId: null },
    });
    fetchStub.respond("GET", "/api/game/42", { body: buildGameThrowsResponse({ id: 42 }) });
    window.history.pushState({}, "", "/game/42");
    await renderApp();
    expect(await screen.findByRole("button", { name: /settings/i })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Statistics" })).toBeNull();
  });
  it("should show the tablet game error with Retry on a summary when the tablet game read fails", async () => {
    fetchStub.respond("GET", "/api/tablet/game", () => Promise.reject(new Error("network down")));
    window.history.pushState({}, "", "/summary/42");
    await renderApp();
    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.getByText("Could not load the game on the tablet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play Again" })).toBeNull();
    expect(window.location.pathname).toBe("/summary/42");
  });
  it("should register unauthorized navigation and clear it when the app unmounts", async () => {
    window.history.pushState({}, "", "/register");
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    const { unmount } = await renderApp();
    expect(await screen.findByRole("heading", { name: "Create an account" })).toBeTruthy();
    expect(setHandler).toHaveBeenCalledTimes(1);
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    await triggerUnauthorizedHandler();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    const count = clearHandler.mock.calls.length;
    await act(async () => {
      unmount();
    });
    expect(clearHandler.mock.calls.length).toBeGreaterThan(count);
  });
  it("should schedule selective route warm-up and run cleanup when the app unmounts", async () => {
    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout");
    const setTimeoutSpy = vi.spyOn(window, "setTimeout");
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    const { unmount } = await renderApp();
    expect(warmRoutes).toHaveBeenCalledTimes(1);
    expect(prefetch).not.toHaveBeenCalled();
    const warmUpIndex = setTimeoutSpy.mock.calls.findIndex(([, delay]) => delay === 300);
    expect(warmUpIndex).toBeGreaterThanOrEqual(0);
    const warmUpTimer = setTimeoutSpy.mock.results[warmUpIndex]?.value;
    await act(async () => {
      unmount();
    });
    expect(clearTimeoutSpy).toHaveBeenCalledWith(warmUpTimer);
  });
  it("should clear the query cache, room, and game stores when unauthorized handler fires", async () => {
    window.history.pushState({}, "", "/start");
    await renderApp();
    expect(await screen.findAllByRole("button", { name: "Create Game" })).not.toHaveLength(0);
    expect(setHandler).toHaveBeenCalledTimes(1);
    fetchStub.respond("GET", "/api/login/success", () => new Promise(() => {}));
    await triggerUnauthorizedHandler();
    expect(queryClient.getQueryData(["auth", "me"])).toBeUndefined();
    expect(resetRoom).toHaveBeenCalledTimes(1);
    expect(resetGame).toHaveBeenCalledTimes(1);
  });
  it("should navigate to login with state.from set to the current pathname when unauthorized", async () => {
    window.history.pushState({}, "", "/start");
    await renderApp();
    expect(await screen.findAllByRole("button", { name: "Create Game" })).not.toHaveLength(0);
    expect(setHandler).toHaveBeenCalledTimes(1);
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    await triggerUnauthorizedHandler();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(window.location.pathname).toBe("/");
    expect(window.history.state?.usr).toEqual({ from: "/start" });
  });
  it("should build its own router when none is given", () => {
    window.history.pushState({}, "", "/unknown-route");
    render(<App />);
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeTruthy();
  });
  it("should render the 404 page when the current route is unknown", async () => {
    window.history.pushState({}, "", "/unknown-route");
    await renderApp();
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
  });
});
