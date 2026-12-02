// @vitest-environment node

vi.mock("@/shared/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
}));

vi.mock("@/shared/api/player", () => ({
  getPlayerPublicProfile: vi.fn(),
}));

vi.mock("@/shared/services/browser/clientLogger", () => ({
  clientLogger: { error: vi.fn() },
}));

import { onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError } from "@/shared/api";
import { getAuthenticatedUser } from "@/shared/api/auth";
import { getPlayerPublicProfile } from "@/shared/api/player";
import { ROUTES } from "@/lib/router/routes";
import { playerQueries } from "@/shared/query/player.queries";
import { queryClient } from "@/shared/query/queryClient";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import {
  buildAuthenticatedPlayer,
  buildPlayerPublicProfile,
} from "@/shared/types/player.test-support";
import { makeLoaderArgs } from "@/test/loaderArgs";
import { publicProfileLoader } from "./publicProfileLoader";

function load(id: string): Promise<Awaited<ReturnType<typeof publicProfileLoader>>> {
  return Promise.resolve(
    publicProfileLoader(
      makeLoaderArgs(new Request(`http://localhost${ROUTES.playerProfile}/${id}`), { id }),
    ),
  );
}

describe("publicProfileLoader", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    queryClient.clear();
    vi.mocked(getAuthenticatedUser).mockResolvedValue(buildAuthenticatedPlayer());
    vi.mocked(getPlayerPublicProfile).mockResolvedValue(buildPlayerPublicProfile());
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it("lets an offline read fail, so the page shows the error instead of waiting", async () => {
    onlineManager.setOnline(false);
    vi.mocked(getPlayerPublicProfile).mockRejectedValue(new NetworkError("Failed to fetch"));

    await expect(load("7")).resolves.toBeNull();

    expect(getPlayerPublicProfile).toHaveBeenCalledWith(7, expect.any(AbortSignal));
    expect(
      queryClient.getQueryState(playerQueries.publicProfile(7).queryKey)?.error,
    ).toBeInstanceOf(NetworkError);
  });

  it("fills the Public profile query of the route id", async () => {
    await load("7");

    expect(getPlayerPublicProfile).toHaveBeenCalledWith(7, expect.any(AbortSignal));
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
    expect(getPlayerPublicProfile).not.toHaveBeenCalled();
  });

  it("keeps a 404 in the query for the page's not-found state, without logging it", async () => {
    vi.mocked(getPlayerPublicProfile).mockRejectedValue(
      new ApiError("Player not found", { status: 404, data: { error: "PLAYER_NOT_FOUND" } }),
    );

    await expect(load("8")).resolves.toBeNull();

    expect(queryClient.getQueryState(playerQueries.publicProfile(8).queryKey)?.status).toBe(
      "error",
    );
    expect(clientLogger.error).not.toHaveBeenCalled();
  });

  it("logs any other failed read and leaves it to the page", async () => {
    vi.mocked(getPlayerPublicProfile).mockRejectedValue(new ApiError("boom", { status: 500 }));

    await expect(load("8")).resolves.toBeNull();

    expect(clientLogger.error).toHaveBeenCalledWith("player.public-profile.fetch.failed", {
      context: { playerId: 8 },
      error: expect.any(ApiError),
    });
  });

  it.each([null, buildAuthenticatedPlayer({ roles: ["ROLE_ADMIN"] })])(
    "sends no read when the session is not a player's (%o)",
    async (user) => {
      vi.mocked(getAuthenticatedUser).mockResolvedValue(user);

      await expect(load("7")).resolves.toBeNull();

      expect(getPlayerPublicProfile).not.toHaveBeenCalled();
    },
  );

  it.each(["abc", "0", "-5", "1e3", "1.5"])(
    "throws a 404 response and sends no request for the invalid id %s",
    async (id) => {
      await expect(load(id)).rejects.toMatchObject({ status: 404 });

      expect(getPlayerPublicProfile).not.toHaveBeenCalled();
    },
  );
});
