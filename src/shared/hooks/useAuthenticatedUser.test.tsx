// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as authApi from "@/shared/api/auth";
import * as store from "@/shared/store";
import { createFetchStub } from "@/test/fetchStub";
import { createMockResponse } from "@/shared/api/test-utils";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import { useAuthenticatedUser } from "./useAuthenticatedUser";
import type { AuthenticatedUser } from "@/shared/api/auth";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { queryClient } from "@/shared/query/queryClient";
import { authQueries } from "@/shared/query/auth.queries";

let getAuthenticatedUserMock: ReturnType<typeof vi.spyOn>;
let setCurrentGameIdMock: ReturnType<typeof vi.spyOn>;
let fetchStub: ReturnType<typeof createFetchStub>;

type DeferredAuth = {
  promise: Promise<Response>;
  resolve: (value: Response) => void;
};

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

function createDeferredAuth(): DeferredAuth {
  let resolvePromise: (value: Response) => void = () => {};

  const promise = new Promise<Response>((resolve) => {
    resolvePromise = resolve;
  });

  return {
    promise,
    resolve: resolvePromise,
  };
}

function wrapper({ children }: { children: ReactNode }): React.JSX.Element {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe("useAuthenticatedUser", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    getAuthenticatedUserMock = vi.spyOn(authApi, "getAuthenticatedUser");
    setCurrentGameIdMock = vi.spyOn(store, "setCurrentGameId");
    vi.spyOn(clientLogger, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    onlineManager.setOnline(true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("should run the auth check while the browser counts as offline", async () => {
    onlineManager.setOnline(false);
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

    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
      await vi.advanceTimersByTimeAsync(10);
    });
    vi.useRealTimers();

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(getAuthenticatedUserMock).toHaveBeenCalledTimes(1);
    expect(result.current.user).toBeNull();
    expect(result.current.error).not.toBeNull();
  });

  it("should pass a live signal and timeoutMs 5000 when starting auth check", async () => {
    fetchStub.respond("GET", "/api/login/success", { status: 401 });
    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });

    expect(getAuthenticatedUserMock).toHaveBeenCalledWith(
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        timeoutMs: 5000,
      }),
    );

    const [firstCallOptions] = getAuthenticatedUserMock.mock.calls[0] ?? [];

    expect(firstCallOptions).toHaveProperty("signal.aborted", false);

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
  });

  it("should abort the request and skip late store updates when the hook unmounts", async () => {
    const deferred = createDeferredAuth();
    fetchStub.respond("GET", "/api/login/success", () => deferred.promise);

    const { unmount } = renderHook(() => useAuthenticatedUser(), { wrapper });
    expect(getAuthenticatedUserMock).toHaveBeenCalledTimes(1);
    expect(getAuthenticatedUserMock).toHaveBeenCalledWith(
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        timeoutMs: 5000,
      }),
    );

    const capturedSignal = fetchStub.requests[0]?.init?.signal;
    unmount();
    expect(capturedSignal?.aborted).toBe(true);

    deferred.resolve(
      createMockResponse({
        body: { ...buildAuthenticatedUser({ gameId: 25 }) },
        headers: { "content-type": "application/json" },
      }),
    );

    await Promise.resolve();
    await Promise.resolve();

    expect(setCurrentGameIdMock).not.toHaveBeenCalled();
  });

  it("should fail the session check instead of caching no session when it times out", async () => {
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

    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
      await vi.advanceTimersByTimeAsync(10);
    });
    vi.useRealTimers();

    await waitFor(() => {
      expect(getAuthenticatedUserMock).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.user).toBeNull();
    expect(result.current.error).toBe("Network error. Please check your connection and try again.");
    const state = queryClient.getQueryState(authQueries.me().queryKey);
    expect(state?.status).toBe("error");
    expect(state?.data).toBeUndefined();
    expect(clientLogger.error).not.toHaveBeenCalled();
  });

  it("should not run a failed session check again when another reader mounts", async () => {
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

    const first = renderHook(() => useAuthenticatedUser(), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
      await vi.advanceTimersByTimeAsync(10);
    });
    vi.useRealTimers();
    await waitFor(() => {
      expect(first.result.current.loading).toBe(false);
    });

    const second = renderHook(() => useAuthenticatedUser(), { wrapper });

    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.error).not.toBeNull();
    expect(getAuthenticatedUserMock).toHaveBeenCalledTimes(1);
  });

  it("should store the joined game of a remembered player as the current game", async () => {
    fetchStub.respond("GET", "/api/login/success", {
      body: {
        ...buildAuthenticatedUser({ roles: ["ROLE_PLAYER"], redirect: "/joined", gameId: 42 }),
      },
    });

    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(setCurrentGameIdMock).toHaveBeenCalledWith(42);
  });

  it("should keep the current game when a remembered player's session answer has no game", async () => {
    fetchStub.respond("GET", "/api/login/success", {
      body: { ...buildAuthenticatedUser({ roles: ["ROLE_PLAYER"], redirect: "/playerprofile" }) },
    });

    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // Only a fresh login or registration clears it; the Waiting room needs the old id to
    // tell a removal.
    expect(setCurrentGameIdMock).not.toHaveBeenCalled();
  });

  it("should leave the current game alone for a remembered admin", async () => {
    fetchStub.respond("GET", "/api/login/success", {
      body: { ...buildAuthenticatedUser({ roles: ["ROLE_ADMIN", "ROLE_PLAYER"], gameId: 42 }) },
    });

    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(setCurrentGameIdMock).not.toHaveBeenCalled();
  });

  it("should leave the current game alone when the session check finds no login", async () => {
    fetchStub.respond("GET", "/api/login/success", { status: 401 });

    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(setCurrentGameIdMock).not.toHaveBeenCalled();
  });

  it("should mark auth as unauthenticated when the auth API resolves null", async () => {
    fetchStub.respond("GET", "/api/login/success", { status: 401 });

    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.user).toBeNull();
    expect(result.current.error).toBeNull();
    expect(queryClient.getQueryState(authQueries.me().queryKey)).toMatchObject({
      status: "success",
      data: null,
    });
  });

  it("should expose the generic login failure when the auth check answers an unexpected shape", async () => {
    fetchStub.respond("GET", "/api/login/success", { body: { success: false } });

    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.user).toBeNull();
    expect(result.current.error).toBe("Login failed. Please try again.");
  });

  it("should expose a mapped auth failure state when the request fails unexpectedly", async () => {
    fetchStub.respond("GET", "/api/login/success", () =>
      Promise.reject(new Error("network failed")),
    );

    const { result } = renderHook(() => useAuthenticatedUser(), { wrapper });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.user).toBeNull();
    expect(result.current.error).toBe("Network error. Please check your connection and try again.");
    expect(clientLogger.error).toHaveBeenCalledWith(
      "auth.bootstrap.failed",
      expect.objectContaining({ context: { timeoutMs: 5000 } }),
    );
    queryClient.clear();
    fetchStub.respond("GET", "/api/login/success", { status: 422 });
    const second = renderHook(() => useAuthenticatedUser(), { wrapper });
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    expect(second.result.current.error).toBe("Login failed. Please try again.");
  });

  it("should reuse the cached auth result when the first auth check already succeeded", async () => {
    fetchStub.respond("GET", "/api/login/success", {
      body: {
        ...buildAuthenticatedUser({
          roles: ["ROLE_ADMIN"],
          id: 3,
        }),
      },
    });

    const firstHook = renderHook(() => useAuthenticatedUser(), { wrapper });

    await waitFor(() => {
      expect(firstHook.result.current.loading).toBe(false);
    });

    firstHook.unmount();

    const secondHook = renderHook(() => useAuthenticatedUser(), { wrapper });

    expect(secondHook.result.current.loading).toBe(false);
    expect(secondHook.result.current.user).toMatchObject({ id: 3 });
    expect(getAuthenticatedUserMock).toHaveBeenCalledTimes(1);
  });
});
