// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockResponse } from "@/shared/api/test-utils";
import { createFetchStub } from "@/test/fetchStub";
import { gameQueries } from "@/shared/query/game.queries";
import { queryClient } from "@/shared/query/queryClient";
import { $currentGameId, $invitation, $gameData, acceptGame, setInvitation } from "@/shared/store";
import { buildGameThrowsResponse } from "@/shared/types/game.test-support";
import { enterRematchLobby, runSummaryAction, type SummaryAction } from "./summaryActions";

class FakeAudio {
  volume = 1;
  currentTime = 0;
  readyState = 1;
  error = null;
  play(): Promise<void> {
    return Promise.resolve();
  }
  pause(): void {}
  load(): void {}
  addEventListener(): void {}
}

const settings = {
  gameId: 42,
  startScore: 501,
  doubleOut: false,
  tripleOut: false,
  status: "finished",
};

const rematch = { success: true, gameId: 77, invitationLink: "/invite/77" };

const started = {
  id: 77,
  status: "started",
  currentRound: 1,
  currentThrowCount: 0,
  players: [],
  settings: { startScore: 501, doubleOut: false, tripleOut: false },
};

const undo = {
  success: true,
  gameId: 42,
  stateVersion: "1",
  scoreboardDelta: { changedPlayers: [], status: "started", currentRound: 1 },
  serverTs: "now",
};

const originalInvitation = { gameId: 42, invitationLink: "/invite/42" };
const tablet = { game: { id: 50, status: "started" as const }, lastFinishedGameId: 42 };

const rows: Array<{
  action: SummaryAction;
  result: "success" | "conflict" | "error" | "start-failure";
}> = [
  ...(["undo", "rematch-start", "rematch"] as const).flatMap((action) =>
    (["success", "conflict", "error"] as const).map((result) => ({ action, result })),
  ),
  { action: "rematch-start", result: "start-failure" },
];

describe("summary actions", () => {
  let fetchStub: ReturnType<typeof createFetchStub>;
  beforeEach(() => {
    fetchStub = createFetchStub();
    vi.stubGlobal("fetch", fetchStub.fetch);
    vi.stubGlobal("Audio", FakeAudio);
    queryClient.clear();
    setInvitation(originalInvitation);
    queryClient.setQueryData(gameQueries.finished(42).queryKey, []);
    queryClient.setQueryData(gameQueries.tablet().queryKey, tablet);
  });
  it.each(rows)("$action with $result", async ({ action, result }) => {
    const failure =
      result === "conflict"
        ? { status: 409, body: { error: "GAME_NOT_NEWEST" } }
        : { status: 500, body: { message: "Server error" } };

    fetchStub.respond("GET", "/api/game/42/settings", { body: settings });

    if (action === "undo") {
      fetchStub.respond(
        "DELETE",
        "/api/game/42/throw/delta",
        result === "success" ? { body: undo } : failure,
      );
    } else {
      fetchStub.respond(
        "POST",
        "/api/room/42/rematch",
        result === "conflict" || result === "error" ? failure : { body: rematch },
      );
      fetchStub.respond(
        "POST",
        "/api/game/77/start",
        result === "start-failure" ? failure : { body: started },
      );
    }

    const outcome = await runSummaryAction(action, 42);

    if (result === "success") {
      expect(outcome).toEqual({
        kind: "navigate",
        path: action === "undo" ? "/game/42" : action === "rematch" ? "/start/77" : "/game/77",
      });
    } else if (result === "conflict") {
      expect(outcome).toEqual({
        kind: "leave",
        path: "/game/50",
        lobbyGameId: null,
        message: "This game can no longer be changed.",
      });
    } else if (result === "start-failure") {
      expect(outcome).toEqual({
        kind: "leave",
        path: "/start/77",
        lobbyGameId: 77,
        message: "Server error. Please try again later.",
      });
    } else {
      expect(outcome).toEqual({ kind: "failed", message: "Server error. Please try again later." });
    }

    expect(queryClient.getQueryData(gameQueries.finished(42).queryKey)).toEqual(
      result === "success" ? undefined : [],
    );
    expect(queryClient.getQueryState(gameQueries.tablet().queryKey)?.isInvalidated).toBe(
      result === "success",
    );
    expect(queryClient.getQueryData(gameQueries.tablet().queryKey)).toEqual(tablet);
    expect($currentGameId.get()).toBe(result === "success" && action !== "undo" ? 77 : 42);
    expect($invitation.get()).toEqual(
      result === "success" && action === "rematch"
        ? null
        : result === "success" && action === "rematch-start"
          ? { gameId: 77, invitationLink: "/invite/77" }
          : originalInvitation,
    );
  });
  // #580
  it.each([
    ["the version of the last ack", "v5", '"v5"'],
    ["no version", null, null],
  ])("undo sends If-Match with %s", async (_label, stateVersion, ifMatch) => {
    fetchStub.respond("DELETE", "/api/game/42/throw/delta", { body: undo });

    await runSummaryAction("undo", 42, () => true, stateVersion);

    expect(new Headers(fetchStub.requests[0]?.init?.headers).get("If-Match")).toBe(ifMatch);
  });

  it("opens the game page when the undo finds a newer state version", async () => {
    fetchStub.respond("DELETE", "/api/game/42/throw/delta", {
      status: 409,
      body: {
        success: false,
        error: "GAME_STATE_VERSION_MISMATCH",
        message: "State version mismatch",
        stateVersion: "v6",
      },
    });

    const outcome = await runSummaryAction("undo", 42, () => true, "v5");

    expect(outcome).toEqual({ kind: "navigate", path: "/game/42" });
    expect(queryClient.getQueryData(gameQueries.finished(42).queryKey)).toBeUndefined();
  });

  it("releases the finished game and room only when entering the lobby", () => {
    enterRematchLobby(42, 77);
    expect($currentGameId.get()).toBe(77);
    expect($invitation.get()).toBeNull();
    expect(queryClient.getQueryData(gameQueries.finished(42).queryKey)).toBeUndefined();
    expect(queryClient.getQueryState(gameQueries.tablet().queryKey)?.isInvalidated).toBe(true);
  });

  it.each(["rematch", "rematch-start"] as const)(
    "preserves the new room when a stale %s completes",
    async (action) => {
      let resolveRequest: (value: Response) => void = () => {};

      fetchStub.respond("GET", "/api/game/42/settings", { body: settings });
      fetchStub.respond(
        "POST",
        "/api/room/42/rematch",
        () =>
          new Promise((resolve) => {
            resolveRequest = resolve;
          }),
      );
      fetchStub.respond("POST", "/api/game/77/start", { body: started });
      let current = true;
      const pending = runSummaryAction(action, 42, () => current);
      await vi.waitFor(() =>
        expect(fetchStub.requests.filter(({ method }) => method === "POST")).toHaveLength(1),
      );
      current = false;
      const nextInvitation = { gameId: 99, invitationLink: "/invite/99" };
      const nextGame = buildGameThrowsResponse({ id: 99 });
      setInvitation(nextInvitation);
      acceptGame(nextGame);
      resolveRequest(
        createMockResponse({ body: rematch, headers: { "content-type": "application/json" } }),
      );
      await pending;
      expect($currentGameId.get()).toBe(99);
      expect($invitation.get()).toEqual(nextInvitation);
      expect($gameData.get()).toEqual(nextGame);
      expect(queryClient.getQueryData(gameQueries.finished(42).queryKey)).toBeUndefined();
      expect(queryClient.getQueryState(gameQueries.tablet().queryKey)?.isInvalidated).toBe(true);
    },
  );
});
