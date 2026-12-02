// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFetchStub } from "@/test/fetchStub";
import { createRematchGame } from "./game";
import { RematchNotStartedError, startRematch } from "@/lib/game/startLobbyGame";
import { ApiValidationError } from "./client";

const rematchExample = {
  success: true,
  gameId: 777,
  invitationLink: "/api/invite/join/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
};

const settingsExample = {
  gameId: 520,
  startScore: 501,
  doubleOut: true,
  tripleOut: false,
  status: "finished",
};

const startExample = {
  id: 777,
  status: "started",
  currentRound: 1,
  currentThrowCount: 0,
  players: [],
  settings: { startScore: 501, doubleOut: true, tripleOut: false },
};

describe("game/rematch api", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;

  beforeEach(() => {
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
  });

  it("returns the contract RematchResponseDto from a single request", async () => {
    fetchStub.respond("POST", "/api/room/520/rematch", { body: rematchExample });
    const response = await createRematchGame(520);
    expect(fetchStub.requests).toHaveLength(1);
    expect(fetchStub.requests[0]).toMatchObject({ method: "POST", path: "/api/room/520/rematch" });
    expect(fetchStub.requests[0]?.init?.body).toBeUndefined();
    expect(response).toEqual(rematchExample);
  });

  it.each([
    ["a null game id", { ...rematchExample, gameId: null }],
    ["no invitation link", { success: true, gameId: 777 }],
  ])("rejects with ApiValidationError when the rematch response has %s", async (_, body) => {
    fetchStub.respond("POST", "/api/room/520/rematch", { body });
    await expect(createRematchGame(520)).rejects.toBeInstanceOf(ApiValidationError);
  });

  it("rejects with ApiValidationError when the rematch response has no success flag", async () => {
    fetchStub.respond("POST", "/api/room/520/rematch", { body: { gameId: 777 } });
    await expect(createRematchGame(520)).rejects.toBeInstanceOf(ApiValidationError);
  });

  it("starts rematch with canonical settings and returns the new game id", async () => {
    fetchStub.respond("GET", "/api/game/520/settings", { body: settingsExample });
    fetchStub.respond("POST", "/api/room/520/rematch", { body: rematchExample });
    fetchStub.respond("POST", "/api/game/777/start", { body: startExample });
    const response = await startRematch(520);
    expect(fetchStub.requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "GET /api/game/520/settings",
      "POST /api/room/520/rematch",
      "POST /api/game/777/start",
    ]);
    expect(fetchStub.requests[1]?.init?.body).toBeUndefined();
    expect(JSON.parse(String(fetchStub.requests[2]?.init?.body))).toEqual({
      startScore: 501,
      doubleOut: true,
      tripleOut: false,
    });
    expect(response).toEqual({ ...rematchExample, settings: settingsExample });
  });

  describe("when a step of the rematch fails", () => {
    it("should reject with the settings error and request no lobby when the settings read fails", async () => {
      fetchStub.respond("GET", "/api/game/520/settings", {
        status: 500,
        body: { message: "Server error" },
      });
      await expect(startRematch(520)).rejects.toMatchObject({
        status: 500,
        message: "Server error",
      });
      expect(fetchStub.requests.filter(({ method }) => method === "POST")).toHaveLength(0);
    });

    it("should reject with ApiValidationError and request no lobby when the settings are invalid", async () => {
      fetchStub.respond("GET", "/api/game/520/settings", {
        body: { ...settingsExample, startScore: "501" },
      });
      await expect(startRematch(520)).rejects.toBeInstanceOf(ApiValidationError);
      expect(fetchStub.requests.filter(({ method }) => method === "POST")).toHaveLength(0);
    });

    it("should reject with the rematch error and start nothing when the lobby request fails", async () => {
      fetchStub.respond("GET", "/api/game/520/settings", { body: settingsExample });
      fetchStub.respond("POST", "/api/room/520/rematch", {
        status: 500,
        body: { message: "Server error" },
      });
      await expect(startRematch(520)).rejects.toMatchObject({
        status: 500,
        message: "Server error",
      });
      expect(fetchStub.requests.filter(({ method }) => method === "POST")).toHaveLength(1);
      expect(fetchStub.requests.some(({ path }) => path === "/api/game/777/start")).toBe(false);
    });

    it("should reject with RematchNotStartedError for the new lobby when the start fails", async () => {
      fetchStub.respond("GET", "/api/game/520/settings", { body: settingsExample });
      fetchStub.respond("POST", "/api/room/520/rematch", { body: rematchExample });
      fetchStub.respond("POST", "/api/game/777/start", {
        status: 500,
        body: { message: "Server error" },
      });
      const error: unknown = await startRematch(520).catch((cause: unknown) => cause);
      expect(error).toBeInstanceOf(RematchNotStartedError);
      expect(error).toMatchObject({ gameId: 777, cause: { status: 500, message: "Server error" } });
    });
  });
});
