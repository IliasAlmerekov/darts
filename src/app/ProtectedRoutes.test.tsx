// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "@/shared/api/auth";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/shared/query/queryClient";
import { createFetchStub } from "@/test/fetchStub";
import { settleQueries } from "@/test/settleQueries";
import { StartPageSkeleton, LoginSuccessSkeleton, UniversalSkeleton } from "@/shared/ui/skeletons";
import ProtectedRoutes from "./ProtectedRoutes";

function buildAuthenticatedUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    success: true,
    roles: ["ROLE_USER"],
    id: 1,
    redirect: "/start",
    gameId: null,
    ...overrides,
  };
}

function renderProtectedRoutes(initialPath: string): ReturnType<typeof render> {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route element={<ProtectedRoutes allowedRoles={["ROLE_ADMIN"]} />}>
            <Route path="*" element={<div data-testid="outlet-content">Protected Content</div>} />
          </Route>
          <Route path="/" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ProtectedRoutes", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  beforeEach(() => {
    queryClient.clear();
    fetchStub = createFetchStub();
    fetchStub.respond("GET", "/api/login/success", () => new Promise(() => {}));
    vi.stubGlobal("fetch", fetchStub.fetch);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should render StartPageSkeleton when loading on a /start route", () => {
    const actual = renderProtectedRoutes("/start");

    const expected = render(<StartPageSkeleton />);
    expect(actual.container.innerHTML).toBe(expected.container.innerHTML);
  });

  it("should render LoginSuccessSkeleton when loading on a /joined route", () => {
    const actual = renderProtectedRoutes("/joined");

    const expected = render(<LoginSuccessSkeleton />);
    expect(actual.container.innerHTML).toBe(expected.container.innerHTML);
  });

  it("should render UniversalSkeleton when loading on an unrelated route", () => {
    const actual = renderProtectedRoutes("/game/42");

    const expected = render(<UniversalSkeleton />);
    expect(actual.container.innerHTML).toBe(expected.container.innerHTML);
  });

  it("should redirect to / when not loading and user is not authenticated", async () => {
    fetchStub.respond("GET", "/api/login/success", { status: 401 });

    renderProtectedRoutes("/game/42");

    expect(await screen.findByText("Login page")).toBeDefined();
    expect(screen.queryByTestId("outlet-content")).toBeNull();
  });

  async function renderWithTimedOutSessionCheck(): Promise<void> {
    vi.useFakeTimers();
    fetchStub.respond(
      "GET",
      "/api/login/success",
      () =>
        new Promise((_resolve, reject) => {
          const signal = fetchStub.requests.at(-1)?.init?.signal;
          signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );

    renderProtectedRoutes("/game/42");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
      await vi.advanceTimersByTimeAsync(10);
    });
    vi.useRealTimers();
  }

  it("should offer Retry instead of the login page when the session check times out", async () => {
    await renderWithTimedOutSessionCheck();

    expect(screen.getByRole("heading", { name: "Could not check your login" })).toBeDefined();
    expect(screen.queryByText("Login page")).toBeNull();
    expect(screen.queryByTestId("outlet-content")).toBeNull();

    fetchStub.respond("GET", "/api/login/success", {
      body: buildAuthenticatedUser({ roles: ["ROLE_ADMIN"] }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await act(async () => {
      await settleQueries(queryClient);
    });

    expect(screen.getByTestId("outlet-content")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("should redirect to the login page when Retry finds no session", async () => {
    await renderWithTimedOutSessionCheck();

    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Login page")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("outlet-content")).toBeNull();
  });

  it("should redirect player users to the Player profile when they lack admin permissions", async () => {
    fetchStub.respond("GET", "/api/login/success", {
      body: buildAuthenticatedUser({ roles: ["ROLE_PLAYER"] }),
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/game/42"]}>
          <Routes>
            <Route element={<ProtectedRoutes allowedRoles={["ROLE_ADMIN"]} />}>
              <Route
                path="/game/42"
                element={<div data-testid="outlet-content">Protected Content</div>}
              />
            </Route>
            <Route path="/joined" element={<div>Waiting room</div>} />
            <Route path="/playerprofile" element={<div>Player profile</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Player profile")).toBeDefined();
    expect(screen.queryByText("Waiting room")).toBeNull();
    expect(screen.queryByTestId("outlet-content")).toBeNull();
  });

  it("should redirect admin users to /start when they lack player permissions", async () => {
    fetchStub.respond("GET", "/api/login/success", {
      body: buildAuthenticatedUser({ roles: ["ROLE_ADMIN"] }),
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/joined"]}>
          <Routes>
            <Route element={<ProtectedRoutes allowedRoles={["ROLE_PLAYER"]} />}>
              <Route
                path="/joined"
                element={<div data-testid="outlet-content">Protected Content</div>}
              />
            </Route>
            <Route path="/start" element={<div data-testid="start-page">Start</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("start-page")).toBeDefined();
    expect(screen.queryByTestId("outlet-content")).toBeNull();
  });

  it("should redirect users without a known role to the login page", async () => {
    fetchStub.respond("GET", "/api/login/success", {
      body: buildAuthenticatedUser({ roles: ["ROLE_USER"] }),
    });

    renderProtectedRoutes("/game/42");

    expect(await screen.findByText("Login page")).toBeDefined();
    expect(screen.queryByTestId("outlet-content")).toBeNull();
  });

  it("should render Outlet when user has the required role", async () => {
    fetchStub.respond("GET", "/api/login/success", {
      body: buildAuthenticatedUser({ roles: ["ROLE_ADMIN"] }),
    });

    renderProtectedRoutes("/game/42");

    expect(await screen.findByTestId("outlet-content")).toBeDefined();
    expect(screen.queryByText("Login page")).toBeNull();
  });
});
