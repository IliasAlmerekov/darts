// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildBackendPlayer, buildGameThrowsResponse } from "@/shared/types/game.test-support";
import { createFetchStub } from "@/test/fetchStub";
import { ApiValidationError } from "./client";
import { getGameThrows, getVersionedGame } from "./game";

describe("getVersionedGame", () => {
  const game = buildGameThrowsResponse({ id: 42, players: [buildBackendPlayer({ id: 1 })] });
  let stub: ReturnType<typeof createFetchStub>;

  beforeEach(() => {
    stub = createFetchStub();
    vi.stubGlobal("fetch", stub.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the game and the version from X-Game-State-Version", async () => {
    stub.respond("GET", "/api/game/42", {
      body: game,
      headers: { "X-Game-State-Version": "v1", ETag: '"other"' },
    });

    await expect(getVersionedGame(42)).resolves.toEqual({
      game: await getGameThrows(42),
      stateVersion: "v1",
    });
  });

  it("falls back to the strong ETag without its quotes", async () => {
    stub.respond("GET", "/api/game/42", { body: game, headers: { ETag: '"v1"' } });

    await expect(getVersionedGame(42)).resolves.toEqual({
      game: await getGameThrows(42),
      stateVersion: "v1",
    });
  });

  it.each([
    ["no version header", {}],
    ["a weak ETag", { ETag: 'W/"v1"' }],
    ["an unquoted ETag", { ETag: "v1" }],
    ["an empty X-Game-State-Version", { "X-Game-State-Version": "" }],
    ["an X-Game-State-Version with a quote", { "X-Game-State-Version": 'v"1' }],
  ])("returns no version for %s", async (_label, headers) => {
    stub.respond("GET", "/api/game/42", { body: game, headers });

    await expect(getVersionedGame(42)).resolves.toEqual({
      game: await getGameThrows(42),
      stateVersion: null,
    });
  });

  it("rejects with ApiValidationError for a malformed game", async () => {
    stub.respond("GET", "/api/game/42", {
      body: { id: 42 },
      headers: { "X-Game-State-Version": "v1" },
    });

    await expect(getVersionedGame(42)).rejects.toBeInstanceOf(ApiValidationError);
  });
});
