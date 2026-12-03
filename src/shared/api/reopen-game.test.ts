// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reopenGame } from "./game";

import { apiClient } from "./client";
import { respondWith } from "./test-utils";

describe("game/reopen api", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("calls PATCH /game/{id}/reopen", async () => {
    const response = {
      id: 77,
      status: "started",
      currentRound: 4,
      activePlayerId: 2,
      currentThrowCount: 0,
      players: [],
      winnerId: null,
      settings: {
        startScore: 301,
        doubleOut: false,
        tripleOut: false,
      },
    };

    const patch = vi.spyOn(apiClient, "patch").mockImplementationOnce(respondWith(response));

    const result = await reopenGame(77);

    expect(patch).toHaveBeenCalledWith(
      "/game/77/reopen",
      undefined,
      expect.objectContaining({ validate: expect.any(Object) }),
    );
    expect(result).toEqual({ type: "full-state", ...response });
  });
});
