// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { $currentGameId, setCurrentGameId } from "@/shared/store";
import { $invitation, setInvitation, GAME_ID_STORAGE_KEY } from "@/shared/store/game-session";
import { $gameData, acceptGame } from "@/shared/store/game-state";
import { queryClient } from "@/shared/query/queryClient";
import { buildGameThrowsResponse } from "@/shared/types/game.test-support";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import { ROUTES } from "@/lib/router/routes";
import { LogoutButton } from "./index";

function renderOnJoinedPage(): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter(
    [
      { path: ROUTES.login, element: <p>Login form</p> },
      { path: ROUTES.joined, element: <LogoutButton /> },
    ],
    { initialEntries: [ROUTES.login, ROUTES.joined], initialIndex: 1 },
  );

  render(<RouterProvider router={router} />);

  return router;
}

interface Deferred {
  promise: Promise<Response>;
  resolve: (value: Response) => void;
  reject: (cause: unknown) => void;
}

function deferred(): Deferred {
  let resolve: (value: Response) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;

  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

describe("LogoutButton", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    fetchStub.respond("POST", "/api/logout", { status: 204 });
    vi.spyOn(clientLogger, "error").mockImplementation(() => {});
    setCurrentGameId(42);
  });

  it("shows a Log out button", () => {
    renderOnJoinedPage();

    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
  });

  it("disables the button while logout runs, so a second press sends nothing", async () => {
    const request = deferred();
    fetchStub.respond("POST", "/api/logout", () => request.promise);
    renderOnJoinedPage();

    const button = screen.getByRole("button", { name: "Log out" });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(button).toHaveProperty("disabled", true);
    expect(fetchStub.requests).toHaveLength(1);

    request.resolve(createMockResponse({ status: 204 }));
    expect(await screen.findByText("Login form")).toBeTruthy();
  });

  it("opens the login page in place of the current entry when logout succeeds", async () => {
    const router = renderOnJoinedPage();

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));

    expect(await screen.findByText("Login form")).toBeTruthy();
    expect(router.state.location.pathname).toBe(ROUTES.login);
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("clears the client session before it opens the login page when logout succeeds", async () => {
    setInvitation({ gameId: 42, invitationLink: "/invite/42" });
    acceptGame(buildGameThrowsResponse());
    queryClient.setQueryData(["session-test"], 1);
    const router = renderOnJoinedPage();
    const pathnamesAtClear: Array<string> = [];

    const unsubscribe = $currentGameId.subscribe((gameId) => {
      if (gameId === null) {
        pathnamesAtClear.push(router.state.location.pathname);
      }
    });

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));

    expect(await screen.findByText("Login form")).toBeTruthy();
    expect(pathnamesAtClear).toEqual([ROUTES.joined]);
    expect($invitation.get()).toBeNull();
    expect($gameData.get()).toBeNull();
    expect(window.sessionStorage.getItem(GAME_ID_STORAGE_KEY)).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    unsubscribe();
  });

  it("keeps the client session and the page when logout fails", async () => {
    fetchStub.respond("POST", "/api/logout", () => Promise.reject(new Error("Failed to fetch")));
    const router = renderOnJoinedPage();

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect($currentGameId.get()).toBe(42);
    expect(router.state.location.pathname).toBe(ROUTES.joined);
  });

  it("stays on the page and shows an error with Retry when logout fails", async () => {
    fetchStub.respond("POST", "/api/logout", () => Promise.reject(new Error("Failed to fetch")));
    const router = renderOnJoinedPage();

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(ROUTES.joined);
  });

  it("sends logout again on Retry and opens the login page when it succeeds", async () => {
    fetchStub.respond("POST", "/api/logout", () => Promise.reject(new Error("Failed to fetch")));
    const router = renderOnJoinedPage();

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    const retry = await screen.findByRole("button", { name: "Retry" });
    fetchStub.respond("POST", "/api/logout", { status: 204 });
    fireEvent.click(retry);

    expect(await screen.findByText("Login form")).toBeTruthy();
    expect(fetchStub.requests).toHaveLength(2);
    expect(router.state.historyAction).toBe("REPLACE");
  });
});
