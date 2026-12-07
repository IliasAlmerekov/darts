// @vitest-environment node
import { expect, it, vi } from "vitest";
import { buildBackendPlayer, buildGameThrowsResponse } from "@/shared/types/game.test-support";
import { createScriptedGameBackend } from "@/shared/types/gameSession.test-support";
import type { GameThrowsResponse } from "@/shared/api/game";
import { TimeoutError } from "@/shared/api";
import { createGameSession } from "./gameSession.logic";

function game(alice = 301, bob = 301): GameThrowsResponse {
  return buildGameThrowsResponse({
    id: 4,
    activePlayerId: alice === 0 ? 2 : 1,
    settings: { startScore: 301, doubleOut: false, tripleOut: false },
    players: [
      buildBackendPlayer({ id: 1, name: "Alice", score: alice, isActive: alice !== 0 }),
      buildBackendPlayer({ id: 2, name: "Bob", score: bob, isActive: alice === 0 }),
      buildBackendPlayer({ id: 3, name: "Carol", score: 301 }),
    ],
  });
}

function deferred<T>() {
  let resolve = (_value: T): void => {};
  let reject = (_error: Error): void => {};

  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });

  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
  }
}

function setup(cachedGame: GameThrowsResponse | null = null) {
  const transport = createScriptedGameBackend();
  const playSound = vi.fn();
  const log = { error: vi.fn(), warn: vi.fn() };
  const onGameChange = vi.fn();
  const onFinished = vi.fn();
  const onlineTarget = new EventTarget();

  return {
    transport,
    onlineTarget,
    playSound,
    log,
    onGameChange,
    onFinished,
    start: () =>
      createGameSession({
        gameId: 4,
        cachedGame,
        transport,
        playSound,
        log,
        onGameChange,
        onFinished,
        onlineTarget,
      }),
  };
}

type Scenario = ReturnType<typeof setup>;

function countLoads(context: Scenario): number {
  return context.transport.requests.filter((request) => request.kind === "load").length;
}

/** A rejected throw and a failed reload leave the session offline. */
async function startOffline(context: Scenario) {
  context.transport.loads.push(game(), new Error("offline"));
  context.transport.throws.push(new Error("conflict"));
  const session = context.start();
  await flush();
  session.throwDart(1);
  await flush();
  expect(session.getView().status).toBe("offline");

  return session;
}

it("blocks input over a cached game until the first load answers", async () => {
  const context = setup(game());
  const load = deferred<GameThrowsResponse>();
  context.transport.loads.push(load.promise);
  const session = context.start();
  expect(session.getView().canThrow).toBe(false);
  load.resolve(game());
  await flush();
  expect(session.getView().canThrow).toBe(true);
});

it("keeps settings available for a cached game while loading", () => {
  const context = setup(game());
  const load = deferred<GameThrowsResponse>();
  context.transport.loads.push(load.promise);
  const session = context.start();
  expect(session.getView().isSettingsDisabled).toBe(false);
  session.dispose();
});

it("disables settings during retry when the first load has no cached game", async () => {
  const context = setup();
  const retry = deferred<GameThrowsResponse>();
  context.transport.loads.push(new Error("offline"), retry.promise);
  const session = context.start();
  await flush();
  expect(session.getView().error).toBeInstanceOf(Error);
  session.retry();
  expect(session.getView().game).toBeNull();
  expect(session.getView().isSettingsDisabled).toBe(true);
  session.dispose();
});

it("offers retry after a cached first load fails", async () => {
  const context = setup(game());
  context.transport.loads.push(new Error("offline"), game());
  const session = context.start();
  await flush();
  expect(session.getView().status).toBe("loadFailed");
  expect(session.getView().canThrow).toBe(false);
  session.retry();
  await flush();
  expect(session.getView().canThrow).toBe(true);
});

it("caps unconfirmed throws at six and undo removes an unsent throw", async () => {
  const context = setup();
  const ack = deferred<GameThrowsResponse>();
  context.transport.loads.push(game());

  const server = (alice: number, bob: number, activePlayerId: number): GameThrowsResponse => {
    const current = game(alice, bob);

    return {
      ...current,
      activePlayerId,
      players: current.players.map((player) => ({
        ...player,
        isActive: player.id === activePlayerId,
      })),
    };
  };

  context.transport.throws.push(
    ack.promise,
    server(299, 301, 1),
    server(298, 301, 2),
    server(298, 300, 2),
    server(298, 299, 2),
  );
  const session = context.start();
  await flush();

  for (let i = 0; i < 6; i++) {
    session.throwDart(1);
  }

  expect(session.getView().isQueueFull).toBe(true);
  expect(session.getView().canUndo).toBe(true);
  session.undo();
  expect(session.getView().isQueueFull).toBe(false);
  expect(context.transport.requests.filter((request) => request.kind === "throw")).toHaveLength(1);
  ack.resolve(server(300, 301, 1));

  for (let i = 0; i < 5; i++) {
    await flush();
  }

  expect(context.transport.requests.filter((request) => request.kind === "throw")).toHaveLength(5);
  expect(context.transport.requests.filter((request) => request.kind === "undo")).toHaveLength(0);
  session.dispose();
});

it("blocks input on reload, goes offline if reload fails and retries", async () => {
  const context = setup();
  const reload = deferred<GameThrowsResponse>();
  context.transport.loads.push(game(), reload.promise, game());
  context.transport.throws.push(new Error("conflict"));
  const session = context.start();
  await flush();
  session.throwDart(1);
  await flush();
  expect(session.getView().status).toBe("syncing");
  expect(session.getView().canThrow).toBe(false);
  reload.reject(new Error("offline"));
  await flush();
  expect(session.getView().status).toBe("offline");
  expect(session.getView().canThrow).toBe(false);
  session.retry();
  await flush();
  expect(session.getView().status).toBe("failed");
  expect(session.getView().canThrow).toBe(true);
});

it("reloads once when the browser comes back online while offline", async () => {
  const context = setup();
  const session = await startOffline(context);
  expect(countLoads(context)).toBe(2);
  context.transport.loads.push(game());
  context.onlineTarget.dispatchEvent(new Event("online"));
  await flush();
  expect(countLoads(context)).toBe(3);
  // The reload succeeded; the "not saved" notice of the rejected throw stays until the next tap.
  expect(session.getView().status).toBe("failed");
  expect(session.getView().canThrow).toBe(true);
  session.dispose();
});

it("starts no second reload for another online event while the first is in flight", async () => {
  const context = setup();
  const session = await startOffline(context);
  const reload = deferred<GameThrowsResponse>();
  context.transport.loads.push(reload.promise);
  context.onlineTarget.dispatchEvent(new Event("online"));
  context.onlineTarget.dispatchEvent(new Event("online"));
  await flush();
  expect(countLoads(context)).toBe(3);
  expect(session.getView().status).toBe("syncing");
  reload.resolve(game());
  await flush();
  expect(session.getView().status).toBe("failed");
  context.onlineTarget.dispatchEvent(new Event("online"));
  await flush();
  expect(countLoads(context)).toBe(3);
  session.dispose();
});

it("starts no load on online while nothing waits for retry", async () => {
  const context = setup();
  context.transport.loads.push(game());
  const session = context.start();
  await flush();
  expect(session.getView().status).toBe("idle");
  context.onlineTarget.dispatchEvent(new Event("online"));
  await flush();
  expect(countLoads(context)).toBe(1);
  session.dispose();
});

it("keeps a failed first load over a cached game waiting for retry on online", async () => {
  const context = setup(game());
  context.transport.loads.push(new Error("offline"));
  const session = context.start();
  await flush();
  expect(session.getView().status).toBe("loadFailed");
  context.onlineTarget.dispatchEvent(new Event("online"));
  await flush();
  expect(countLoads(context)).toBe(1);
  expect(session.getView().status).toBe("loadFailed");
  session.dispose();
});

it("stops listening for online after disposal", async () => {
  const context = setup();
  const addListener = vi.spyOn(context.onlineTarget, "addEventListener");
  const removeListener = vi.spyOn(context.onlineTarget, "removeEventListener");
  const session = await startOffline(context);
  expect(removeListener).not.toHaveBeenCalled();
  session.dispose();
  expect(removeListener).toHaveBeenCalledWith("online", addListener.mock.calls[0]?.[1]);
  context.onlineTarget.dispatchEvent(new Event("online"));
  await flush();
  expect(countLoads(context)).toBe(2);
});

it("drops the queue after a timed-out head throw and shows a throw the server kept once", async () => {
  const context = setup();
  const head = deferred<GameThrowsResponse>();
  const withThrow = game(281);

  const kept = {
    ...withThrow,
    players: withThrow.players.map((player) =>
      player.id === 1
        ? {
            ...player,
            throwsInCurrentRound: 1,
            currentRoundThrows: [{ value: 20, isDouble: false, isTriple: false, isBust: false }],
          }
        : player,
    ),
  };

  context.transport.loads.push(game(), kept);
  context.transport.throws.push(head.promise);
  const session = context.start();
  await flush();

  session.throwDart(20);
  session.throwDart(5);
  await flush();
  expect(session.getView().status).toBe("syncing");
  head.reject(new TimeoutError("Request timed out after 8000ms"));
  await flush();

  const view = session.getView();
  const alice = view.activePlayers.find((player) => player.id === 1);
  expect(view.status).toBe("failed");
  expect(view.canThrow).toBe(true);
  expect(alice?.score).toBe(281);
  expect(alice?.throwCount).toBe(1);
  expect(context.transport.requests.map((request) => request.kind)).toEqual([
    "load",
    "throw",
    "load",
  ]);
  session.dispose();
});

it("ignores a load after disposal", async () => {
  const context = setup();
  const load = deferred<GameThrowsResponse>();
  context.transport.loads.push(load.promise);
  const session = context.start();
  const listener = vi.fn();
  session.subscribe(listener);
  listener.mockClear();
  session.dispose();
  load.resolve(game());
  await flush();
  expect(listener).not.toHaveBeenCalled();
  expect(context.onGameChange).not.toHaveBeenCalled();
  expect(context.log.error).not.toHaveBeenCalled();
});

it("waits for checkout acknowledgement before finish and sends only one finish request", async () => {
  const context = setup();
  const ack = deferred<GameThrowsResponse>();
  const finish = deferred<[]>();
  context.transport.loads.push(game(20));
  context.transport.throws.push(ack.promise);
  context.transport.finishes.push(finish.promise);
  const session = context.start();
  await flush();
  session.throwDart(20);
  expect(session.getView().shouldShowFinishOverlay).toBe(true);
  session.finishGame();
  expect(context.transport.requests.filter((request) => request.kind === "finish")).toHaveLength(0);
  ack.resolve(game(0));
  await flush();
  session.finishGame();
  session.finishGame();
  expect(context.transport.requests.filter((request) => request.kind === "finish")).toHaveLength(1);
  finish.resolve([]);
  await flush();
  expect(context.onFinished).toHaveBeenCalledWith([]);
  expect(session.getView().isFinished).toBe(true);
});

it("clears an earlier finish error when undo enables another first checkout", async () => {
  const context = setup();
  context.transport.loads.push(game(20));
  context.transport.throws.push(game(0), game(0));
  context.transport.undos.push(game(20));
  context.transport.finishes.push(new Error("finish failed"));
  const session = context.start();
  await flush();
  session.throwDart(20);
  await flush();
  session.finishGame();
  await flush();
  expect(session.getView().finishError).not.toBeNull();
  session.continueGame();
  session.undo();
  await flush();
  expect(session.getView().shouldShowFinishOverlay).toBe(false);
  session.throwDart(20);
  await flush();
  expect(session.getView().shouldShowFinishOverlay).toBe(true);
  expect(session.getView().finishError).toBeNull();
});

it("ignores a throw acknowledgement after disposal", async () => {
  const context = setup();
  const ack = deferred<GameThrowsResponse>();
  context.transport.loads.push(game());
  context.transport.throws.push(ack.promise);
  const session = context.start();
  await flush();
  session.throwDart(1);
  const before = session.getView();
  context.onGameChange.mockClear();
  session.dispose();
  ack.resolve(game(300));
  await flush();
  expect(session.getView()).toEqual(before);
  expect(context.onGameChange).not.toHaveBeenCalled();
  expect(context.playSound).not.toHaveBeenCalled();
  expect(context.log.error).not.toHaveBeenCalled();
});

it("ignores a finish response after disposal", async () => {
  const context = setup();
  const finish = deferred<[]>();
  context.transport.loads.push(game(20));
  context.transport.throws.push(game(0));
  context.transport.finishes.push(finish.promise);
  const session = context.start();
  await flush();
  session.throwDart(20);
  await flush();
  session.finishGame();
  context.onGameChange.mockClear();
  session.dispose();
  finish.resolve([]);
  await flush();
  expect(context.onFinished).not.toHaveBeenCalled();
  expect(context.onGameChange).not.toHaveBeenCalled();
  expect(context.log.error).not.toHaveBeenCalled();
});

it("ignores an undo acknowledgement after disposal", async () => {
  const context = setup();
  const ack = deferred<GameThrowsResponse>();
  context.transport.loads.push(game());
  context.transport.throws.push(game(300));
  context.transport.undos.push(ack.promise);
  const session = context.start();
  await flush();
  session.throwDart(1);
  await flush();
  session.undo();
  const before = session.getView();
  context.onGameChange.mockClear();
  context.playSound.mockClear();
  session.dispose();
  ack.resolve(game());
  await flush();
  expect(session.getView()).toEqual(before);
  expect(context.onGameChange).not.toHaveBeenCalled();
  expect(context.playSound).not.toHaveBeenCalled();
  expect(context.log.error).not.toHaveBeenCalled();
});

it("opens the summary after the last active player checkout is acknowledged", async () => {
  const context = setup();
  const initial = game(20);
  const carol = initial.players[2];

  if (!carol) {
    throw new Error("Expected Carol");
  }

  const before = {
    ...initial,
    players: [initial.players[0], initial.players[1], { ...carol, score: 0 }].filter(
      (player) => player !== undefined,
    ),
  };

  const finished = {
    ...game(0),
    status: "finished" as const,
    winnerId: 3,
    players: game(0).players.map((player) => (player.id === 3 ? { ...player, score: 0 } : player)),
  };

  context.transport.loads.push(before);
  context.transport.throws.push(finished);
  const session = context.start();
  await flush();
  session.throwDart(20);
  await flush();
  expect(session.getView().isFinished).toBe(true);
  expect(session.getView().shouldShowFinishOverlay).toBe(false);
});

it("sends throws in tap order, one at a time", async () => {
  const context = setup();
  const first = deferred<GameThrowsResponse>();
  context.transport.loads.push(game());
  context.transport.throws.push(first.promise, game(262));
  const session = context.start();
  await flush();
  session.throwDart(20);
  session.throwDart(19);
  expect(
    context.transport.requests
      .filter((request) => request.kind === "throw")
      .map((request) => request.throwData?.value),
  ).toEqual([20]);
  first.resolve(game(281));
  await flush();
  expect(
    context.transport.requests
      .filter((request) => request.kind === "throw")
      .map((request) => request.throwData?.value),
  ).toEqual([20, 19]);
});

it("undoes the first checkout from the overlay and opens it again on a new checkout", async () => {
  const context = setup();
  context.transport.loads.push(game(20));
  context.transport.throws.push(game(0), game(0));
  context.transport.undos.push(game(20));
  const session = context.start();
  await flush();
  session.throwDart(20);
  await flush();
  expect(session.getView().shouldShowFinishOverlay).toBe(true);
  session.undoFromOverlay();
  await flush();
  expect(session.getView().shouldShowFinishOverlay).toBe(false);
  session.throwDart(20);
  await flush();
  expect(session.getView().shouldShowFinishOverlay).toBe(true);
});

it("rejects a first load for another game and offers retry over cached state", async () => {
  const context = setup(game());
  context.transport.loads.push({ ...game(), id: 99 });
  const session = context.start();
  await flush();
  expect(session.getView().game?.id).toBe(4);
  expect(session.getView().status).toBe("loadFailed");
  expect(session.getView().canThrow).toBe(false);
  expect(context.onGameChange).not.toHaveBeenCalled();
});

it("rejects a reload for another game and stays offline for retry", async () => {
  const context = setup();
  context.transport.loads.push(game(), { ...game(), id: 99 });
  context.transport.throws.push(new Error("conflict"));
  const session = context.start();
  await flush();
  context.onGameChange.mockClear();
  session.throwDart(1);
  await flush();
  expect(session.getView().game?.id).toBe(4);
  expect(session.getView().status).toBe("offline");
  expect(session.getView().canThrow).toBe(false);
  expect(context.onGameChange.mock.calls.every(([shown]) => shown?.id === 4)).toBe(true);
});

it("does not show a cached game belonging to another session", () => {
  const context = setup({ ...game(), id: 99 });
  context.transport.loads.push(new Promise(() => {}));
  const session = context.start();
  expect(session.getView().game).toBeNull();
  expect(session.getView().canThrow).toBe(false);
});

it("calls the listeners twice for one throw tap through to its ack", async () => {
  const context = setup();
  const ack = deferred<GameThrowsResponse>();
  context.transport.loads.push(game());
  context.transport.throws.push(ack.promise);
  const session = context.start();
  await flush();
  const listener = vi.fn();
  session.subscribe(listener);
  listener.mockClear();
  session.throwDart(1);
  expect(listener).toHaveBeenCalledTimes(1);
  ack.resolve(game(300));
  await flush();
  expect(session.getView().status).toBe("idle");
  expect(listener).toHaveBeenCalledTimes(2);
  session.dispose();
});

it("returns the same active players while the session state does not change", async () => {
  const context = setup();
  const ack = deferred<GameThrowsResponse>();
  context.transport.loads.push(game());
  context.transport.throws.push(ack.promise);
  const session = context.start();
  await flush();
  session.throwDart(1);
  expect(session.getView().activePlayers).toBe(session.getView().activePlayers);
  session.dispose();
});

it("replays the pending queue once for a throw tap", async () => {
  const context = setup();
  const ack = deferred<GameThrowsResponse>();
  context.transport.loads.push(game());
  context.transport.throws.push(ack.promise);
  const session = context.start();
  await flush();
  const shownInListener: Array<GameThrowsResponse | null> = [];

  session.subscribe(() => {
    shownInListener.push(session.getView().game);
  });

  shownInListener.length = 0;
  context.onGameChange.mockClear();
  session.throwDart(1);

  // A second replay of the queue would build another game object.
  const shown = session.getView().game;
  expect(shown?.players[0]?.score).toBe(300);
  expect(context.onGameChange).toHaveBeenCalledTimes(1);
  expect(context.onGameChange.mock.calls[0]?.[0]).toBe(shown);
  expect(shownInListener).toHaveLength(1);
  expect(shownInListener[0]).toBe(shown);
  expect(session.getView().game).toBe(shown);
  session.dispose();
});

it("keeps the same active players when the tapped throw is sent", async () => {
  const context = setup();
  const ack = deferred<GameThrowsResponse>();
  context.transport.loads.push(game());
  context.transport.throws.push(ack.promise);
  const session = context.start();
  await flush();
  const activeInListener: Array<unknown> = [];

  session.subscribe(() => {
    activeInListener.push(session.getView().activePlayers);
  });

  activeInListener.length = 0;
  session.throwDart(1);

  expect(context.transport.requests.filter((request) => request.kind === "throw")).toHaveLength(1);
  expect(activeInListener).toHaveLength(1);
  expect(session.getView().activePlayers).toBe(activeInListener[0]);
  session.dispose();
});
