// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "@/shared/api/auth";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/shared/query/queryClient";
import { authQueries } from "@/shared/query/auth.queries";
import { createFetchStub } from "@/test/fetchStub";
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
  beforeEach(() => {
    queryClient.clear();
    const fetchStub = createFetchStub();
    fetchStub.respond("GET", "/api/login/success", () => new Promise(() => {}));
    vi.stubGlobal("fetch", fetchStub.fetch);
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

  it("should redirect to / when not loading and user is not authenticated", () => {
    queryClient.setQueryData(authQueries.me().queryKey, null);

    renderProtectedRoutes("/game/42");

    expect(screen.getByText("Login page")).toBeDefined();
    expect(screen.queryByTestId("outlet-content")).toBeNull();
  });

  it("should redirect player users to the Player profile when they lack admin permissions", () => {
    queryClient.setQueryData(
      authQueries.me().queryKey,
      buildAuthenticatedUser({ roles: ["ROLE_PLAYER"] }),
    );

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

    expect(screen.getByText("Player profile")).toBeDefined();
    expect(screen.queryByText("Waiting room")).toBeNull();
    expect(screen.queryByTestId("outlet-content")).toBeNull();
  });

  it("should redirect admin users to /start when they lack player permissions", () => {
    queryClient.setQueryData(
      authQueries.me().queryKey,
      buildAuthenticatedUser({ roles: ["ROLE_ADMIN"] }),
    );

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

    expect(screen.getByTestId("start-page")).toBeDefined();
    expect(screen.queryByTestId("outlet-content")).toBeNull();
  });

  it("should redirect users without a known role to the login page", () => {
    queryClient.setQueryData(
      authQueries.me().queryKey,
      buildAuthenticatedUser({ roles: ["ROLE_USER"] }),
    );

    renderProtectedRoutes("/game/42");

    expect(screen.getByText("Login page")).toBeDefined();
    expect(screen.queryByTestId("outlet-content")).toBeNull();
  });

  it("should render Outlet when user has the required role", () => {
    queryClient.setQueryData(
      authQueries.me().queryKey,
      buildAuthenticatedUser({ roles: ["ROLE_ADMIN"] }),
    );

    renderProtectedRoutes("/game/42");

    expect(screen.getByTestId("outlet-content")).toBeDefined();
    expect(screen.queryByText("Login page")).toBeNull();
  });
});
