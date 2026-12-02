// @vitest-environment jsdom

import { onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError } from "@/shared/api";
import { ROUTES } from "@/lib/router/routes";
import { playerQueries } from "@/shared/query/player.queries";
import { queryClient } from "@/shared/query/queryClient";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import {
  buildAuthenticatedPlayer,
  buildPlayerPublicProfile,
} from "@/shared/types/player.test-support";
import { makeLoaderArgs } from "@/test/loaderArgs";
import { createFetchStub } from "@/test/fetchStub";
import { publicProfileLoader } from "./publicProfileLoader";

function load(id: string): Promise<Awaited<ReturnType<typeof publicProfileLoader>>> {
  return Promise.resolve(
    publicProfileLoader(
      makeLoaderArgs(new Request(`http://localhost${ROUTES.playerProfile}/${id}`), { id }),
    ),
  );
}

describe("publicProfileLoader", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  let logError: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    logError = vi.spyOn(clientLogger, "error").mockImplementation(() => {});
    queryClient.clear();
    fetchStub.respond("GET", "/api/login/success", { body: buildAuthenticatedPlayer() });
    fetchStub.respond("GET", "/api/player/7/profile", { body: buildPlayerPublicProfile() });
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it("lets an offline read fail, so the page shows the error instead of waiting", async () => {
    onlineManager.setOnline(false);
    fetchStub.respond("GET", "/api/player/7/profile", () =>
      Promise.reject(new Error("Failed to fetch")),
    );

    await expect(load("7")).resolves.toBeNull();

    expect(fetchStub.requests).toContainEqual(
      expect.objectContaining({
        method: "GET",
        path: "/api/player/7/profile",
        init: expect.objectContaining({ signal: expect.any(AbortSignal) }),
      }),
    );
    expect(
      queryClient.getQueryState(playerQueries.publicProfile(7).queryKey)?.error,
    ).toBeInstanceOf(NetworkError);
  });

  it("fills the Public profile query of the route id", async () => {
    await load("7");

    expect(fetchStub.requests).toContainEqual(
      expect.objectContaining({
        method: "GET",
        path: "/api/player/7/profile",
        init: expect.objectContaining({ signal: expect.any(AbortSignal) }),
      }),
    );
    expect(queryClient.getQueryData(playerQueries.publicProfile(7).queryKey)?.displayName).toBe(
      "Anna",
    );
  });

  it("redirects the player's own id to their own Player profile without a read", async () => {
    const result = load("42");

    await expect(result).rejects.toMatchObject({ status: 302 });
    const response = await result.catch((cause: unknown) => cause);
    expect(response instanceof Response && response.headers.get("Location")).toBe(
      ROUTES.playerProfile,
    );
    expect(fetchStub.requests.filter((request) => request.path.includes("/profile"))).toEqual([]);
  });

  it("keeps a 404 in the query for the page's not-found state, without logging it", async () => {
    fetchStub.respond("GET", "/api/player/8/profile", {
      status: 404,
      body: { error: "PLAYER_NOT_FOUND" },
    });

    await expect(load("8")).resolves.toBeNull();

    expect(queryClient.getQueryState(playerQueries.publicProfile(8).queryKey)?.status).toBe(
      "error",
    );
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs any other failed read and leaves it to the page", async () => {
    fetchStub.respond("GET", "/api/player/8/profile", { status: 500, body: { message: "boom" } });

    await expect(load("8")).resolves.toBeNull();

    expect(logError).toHaveBeenCalledWith("player.public-profile.fetch.failed", {
      context: { playerId: 8 },
      error: expect.any(ApiError),
    });
  });

  it.each([null, buildAuthenticatedPlayer({ roles: ["ROLE_ADMIN"] })])(
    "sends no read when the session is not a player's (%o)",
    async (user) => {
      fetchStub.respond(
        "GET",
        "/api/login/success",
        user === null ? { status: 401 } : { body: user },
      );

      await expect(load("7")).resolves.toBeNull();

      expect(fetchStub.requests.filter((request) => request.path.includes("/profile"))).toEqual([]);
    },
  );

  it.each(["abc", "0", "-5", "1e3", "1.5"])(
    "throws a 404 response and sends no request for the invalid id %s",
    async (id) => {
      await expect(load(id)).rejects.toMatchObject({ status: 404 });

      expect(fetchStub.requests.filter((request) => request.path.includes("/profile"))).toEqual([]);
    },
  );
});
