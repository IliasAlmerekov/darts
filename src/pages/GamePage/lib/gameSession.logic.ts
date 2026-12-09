import { applyScoreboardDelta } from "@/lib/game/applyScoreboardDelta";
import { parseThrowValue, type ParsedThrow } from "@/lib/game/parseThrowValue";
import { getFinishedPlayers, mapPlayersToUI } from "@/lib/game/player-mappers";
import type { UIPlayer } from "@/types";
import { applyOptimisticThrow, applyOptimisticUndo } from "./optimisticThrow.logic";
import type {
  GameSettings,
  GameSummaryResponse,
  GameThrowsResponse,
  ThrowAckResponse,
  ThrowRequest,
  UndoAckResponse,
  VersionedGame,
} from "@/shared/api/game";
import type { ClientLogDetails, ClientLogger } from "@/shared/services/browser/clientLogger";
import type { SoundType } from "@/shared/services/browser/soundPlayer";
import { isApiErrorCode } from "@/lib/error/api-error-code";
import { toUserErrorMessage } from "@/lib/error/error-to-user-message";

/** True when any player has a throw in the current round or in a finished round. */
function hasThrowHistory(gameData: GameThrowsResponse | null): boolean {
  if (!gameData) {
    return false;
  }

  return gameData.players.some(
    (player) => player.currentRoundThrows.length > 0 || player.roundHistory.length > 0,
  );
}

/**
 * True when an unfinished game has one active player left and at least one finished. The server
 * finishes the game at that point, so the page shows no finish overlay and takes no throw.
 */
function isLastActivePlayerLeft(gameData: GameThrowsResponse | null): boolean {
  if (!gameData || gameData.status === "finished") {
    return false;
  }

  const activePlayersCount = gameData.players.filter((player) => player.score > 0).length;
  const finishedPlayersCount = gameData.players.filter((player) => player.score === 0).length;

  return activePlayersCount === 1 && finishedPlayersCount >= 1;
}

/** ADR 0003: two full turns may wait for the server. */
const MAX_UNCONFIRMED_THROWS = 6;

type PendingOp = { kind: "throw"; playerId: number; throwData: ParsedThrow } | { kind: "undo" };

/**
 * State after a rejected request. `reloading`: the game is being read again. `resyncing`: the
 * game is being read again after the server reported a newer state version (#580); the reload
 * ends without a notice. `checkingFinish`: the game is being read again after the server refused
 * a throw; the reload ends without a notice when the game is finished, else like `reloading`.
 * `failed`: the reload worked and the player still has to learn that the last throws were lost.
 * `offline`: the reload failed as well, so input waits for Retry. `loadFailed`: the first load
 * failed while the store showed a copy of the game; no tap was lost, and input waits for Retry.
 */
type Recovery =
  "none" | "reloading" | "resyncing" | "checkingFinish" | "failed" | "offline" | "loadFailed";

type ReloadRecovery = Extract<Recovery, "reloading" | "resyncing" | "checkingFinish">;

function isReloading(recovery: Recovery): recovery is ReloadRecovery {
  return recovery === "reloading" || recovery === "resyncing" || recovery === "checkingFinish";
}

interface GameSession {
  /** The game as the server acknowledged it. */
  confirmed: GameThrowsResponse | null;
  /** Throws and undos the server has not acknowledged yet, in tap order. */
  pending: ReadonlyArray<PendingOp>;
  /** True while the request for `pending[0]` is on its way. */
  isHeadSent: boolean;
  recovery: Recovery;
  /**
   * The last state version the server reported for `confirmed`, sent as `If-Match` with the
   * next throw or undo. `null` while unknown: the request then goes out without a condition.
   */
  stateVersion: string | null;
  /**
   * The player whose checkout opened the finish overlay. Only the first checkout, a throw that
   * takes a player to 0 while no other player is at 0, opens it. A load starts with none.
   */
  finishOverlayPlayerId: number | null;
}

/**
 * The fields the screen is built from. Without `isHeadSent`: a state that differs only in it
 * takes over the shown game and the view of the state before (`reuseShownState`).
 */
type VisibleSession = Omit<GameSession, "isHeadSent">;

/**
 * `failed` and `offline` follow a rejected request, so throws were lost. `loadFailed` follows a
 * failed first load over a cached game, which lost no tap. `offline` and `loadFailed` wait for
 * Retry.
 */
export type SyncStatus = "idle" | "syncing" | "failed" | "offline" | "loadFailed";

interface QueueView {
  status: SyncStatus;
  canThrow: boolean;
  canUndo: boolean;
  canRetry: boolean;
  /** The server has finished the game and acknowledged every tap, so the summary may open. */
  isFinished: boolean;
  isQueueFull: boolean;
  canOpenSettings: boolean;
  shouldShowFinishOverlay: boolean;
  /** The overlay's Finish game may be sent: the server acknowledged every tap (#96). */
  canFinishGame: boolean;
  activePlayers: Array<UIPlayer>;
  finishedPlayers: Array<UIPlayer>;
  activePlayer: GameThrowsResponse["players"][number] | null;
}

function createState(
  game: GameThrowsResponse | null,
  stateVersion: string | null = null,
): GameSession {
  return {
    confirmed: game,
    pending: [],
    isHeadSent: false,
    recovery: "none",
    stateVersion,
    finishOverlayPlayerId: null,
  };
}

function applyOp(game: GameThrowsResponse, op: PendingOp): GameThrowsResponse {
  if (op.kind === "throw") {
    return applyOptimisticThrow(game, op.throwData, op.playerId) ?? game;
  }

  return applyOptimisticUndo(game) ?? game;
}

/** Each state object's shown game, replayed once: one replay clones every player's rounds. */
const shownGameCache = new WeakMap<VisibleSession, GameThrowsResponse | null>();

/** The scoreboard on screen: the pending throws and undos replayed over the confirmed game. */
function getShownGame(session: VisibleSession): GameThrowsResponse | null {
  if (shownGameCache.has(session)) {
    return shownGameCache.get(session) ?? null;
  }

  const shown =
    session.confirmed === null ? null : session.pending.reduce(applyOp, session.confirmed);

  shownGameCache.set(session, shown);

  return shown;
}

function countUnconfirmedThrows(session: VisibleSession): number {
  return session.pending.filter((op) => op.kind === "throw").length;
}

/** Each state object's view, built once: a stable `activePlayers` lets the scoreboard skip renders. */
const viewCache = new WeakMap<VisibleSession, QueueView>();

function getGameSessionView(session: VisibleSession): QueueView {
  const cached = viewCache.get(session);

  if (cached !== undefined) {
    return cached;
  }

  const view = buildGameSessionView(session);
  viewCache.set(session, view);

  return view;
}

function buildGameSessionView(session: VisibleSession): QueueView {
  const isWaitingForRetry = session.recovery === "offline" || session.recovery === "loadFailed";
  const isBlocked = isWaitingForRetry || isReloading(session.recovery);
  const isQueueFull = countUnconfirmedThrows(session) >= MAX_UNCONFIRMED_THROWS;
  const shown = getShownGame(session);
  const players = mapPlayersToUI(shown?.players ?? [], shown?.currentRound);
  const activePlayers = players.filter((player) => player.score > 0);
  const finishedPlayers = getFinishedPlayers(players);

  // A rejected checkout rolls the score back, which closes the overlay with it.
  const shouldShowFinishOverlay =
    shown?.status !== "finished" &&
    !isLastActivePlayerLeft(shown) &&
    players.some((player) => player.id === session.finishOverlayPlayerId && player.score === 0);

  let status: SyncStatus = "idle";

  if (session.recovery === "offline" || session.recovery === "loadFailed") {
    status = session.recovery;
  } else if (session.pending.length > 0 || isReloading(session.recovery)) {
    status = "syncing";
  } else if (session.recovery === "failed") {
    status = "failed";
  }

  return {
    status,
    // The server finishes the game once one active player is left and would reject the next
    // tap, so throw input closes with the winning throw. Undo stays open to take it back.
    canThrow:
      !isBlocked &&
      !isQueueFull &&
      !shouldShowFinishOverlay &&
      shown?.status === "started" &&
      !isLastActivePlayerLeft(shown),
    canUndo: !isBlocked && !shouldShowFinishOverlay && hasThrowHistory(shown),
    canOpenSettings: status !== "syncing" && !hasThrowHistory(shown),
    shouldShowFinishOverlay,
    canFinishGame:
      shouldShowFinishOverlay && session.recovery === "none" && session.pending.length === 0,
    activePlayers,
    finishedPlayers,
    activePlayer: shown?.players.find((player) => player.id === shown.activePlayerId) ?? null,
    canRetry: isWaitingForRetry,
    // The server finishes the game with the winning throw. Leaving the page drops
    // unacknowledged taps, so the summary waits until the server confirmed every one (#96).
    isFinished: !isBlocked && session.pending.length === 0 && shown?.status === "finished",
    isQueueFull,
  };
}

/** A tap clears the "not saved" notice of the previous failure. */
function clearFailedNotice(recovery: Recovery): Recovery {
  return recovery === "failed" ? "none" : recovery;
}

/**
 * Queues a throw for the active player of the shown game. Returns null when the throw cannot
 * be taken now. Throws `ApiError` for a value the keyboard cannot produce.
 */
function enqueueThrow(session: GameSession, value: string | number): GameSession | null {
  const shown = getShownGame(session);

  if (!getGameSessionView(session).canThrow || shown === null || shown.activePlayerId === null) {
    return null;
  }

  const throwData = parseThrowValue(value);
  const playerId = shown.activePlayerId;
  const next = applyOptimisticThrow(shown, throwData, playerId);

  if (next === null) {
    return null;
  }

  const isFirstCheckout =
    !shown.players.some((player) => player.score === 0) &&
    next.players.some((player) => player.id === playerId && player.score === 0);

  return {
    ...session,
    pending: [...session.pending, { kind: "throw", playerId, throwData }],
    recovery: clearFailedNotice(session.recovery),
    finishOverlayPlayerId: isFirstCheckout ? playerId : session.finishOverlayPlayerId,
  };
}

/**
 * Steps the shown game back by one throw. An unsent throw leaves the queue and the server never
 * sees it; otherwise an undo request joins the queue.
 */
function enqueueUndo(session: GameSession): GameSession {
  if (!getGameSessionView(session).canUndo) {
    return session;
  }

  const lastIndex = session.pending.length - 1;
  const last = session.pending[lastIndex];
  const isLastSent = lastIndex === 0 && session.isHeadSent;

  const pending: ReadonlyArray<PendingOp> =
    last?.kind === "throw" && !isLastSent
      ? session.pending.slice(0, lastIndex)
      : [...session.pending, { kind: "undo" }];

  return { ...session, pending, recovery: clearFailedNotice(session.recovery) };
}

/** The overlay's Continue: play goes on, and later checkouts open no overlay. */
function closeFinishOverlay(session: GameSession): GameSession {
  return { ...session, finishOverlayPlayerId: null };
}

/**
 * The server finished the game from the overlay's Finish game, so the summary may open. Finishing
 * changed the game's state version, and the answer does not carry the new one.
 */
function markGameFinished(session: GameSession): GameSession {
  if (session.confirmed === null) {
    return session;
  }

  return {
    ...session,
    confirmed: { ...session.confirmed, status: "finished" },
    stateVersion: null,
  };
}

function undoOverlay(session: GameSession): GameSession {
  if (
    isReloading(session.recovery) ||
    session.recovery === "offline" ||
    session.recovery === "loadFailed"
  ) {
    return session;
  }

  return enqueueUndo(closeFinishOverlay(session));
}

/** Marks the oldest pending op as sent and returns it, or null when nothing may be sent now. */
function takeNextOp(session: GameSession): { session: GameSession; op: PendingOp } | null {
  const head = session.pending[0];

  if (head === undefined || session.isHeadSent || session.recovery !== "none") {
    return null;
  }

  return { session: { ...session, isHeadSent: true }, op: head };
}

/**
 * True when `next` differs from `previous` only in `isHeadSent`. Nothing on screen depends on
 * `isHeadSent`, so such a state shows the same game and the same view. Every other field is
 * compared, so a field added to `GameSession` later is compared as well.
 */
function isHeadSentOnlyChange(previous: GameSession, next: GameSession): boolean {
  if (next.isHeadSent === previous.isHeadSent) {
    return false;
  }

  const before = new Map(Object.entries({ ...previous, isHeadSent: next.isHeadSent }));
  const after = Object.entries(next);

  return after.length === before.size && after.every(([key, value]) => before.get(key) === value);
}

/** Hands the shown game and the view of `previous` to `next`, which shows the same. */
function reuseShownState(previous: GameSession, next: GameSession): void {
  shownGameCache.set(next, getShownGame(previous));
  viewCache.set(next, getGameSessionView(previous));
}

function toThrowRequest(op: Extract<PendingOp, { kind: "throw" }>): ThrowRequest {
  return { playerId: op.playerId, ...op.throwData };
}

function confirmHead(
  session: GameSession,
  confirmed: GameThrowsResponse,
  stateVersion: string,
): GameSession {
  return {
    ...session,
    confirmed,
    stateVersion,
    pending: session.pending.slice(1),
    isHeadSent: false,
  };
}

/**
 * Applies the server's answer to the sent throw. Returns null when the answer disagrees with
 * the client, such as another active player, so the caller reloads the game.
 */
function applyThrowAck(session: GameSession, ack: ThrowAckResponse): GameSession | null {
  const head = session.pending[0];
  const { confirmed } = session;

  if (
    head?.kind !== "throw" ||
    !session.isHeadSent ||
    confirmed === null ||
    !ack.success ||
    ack.gameId !== confirmed.id
  ) {
    return null;
  }

  const expected = applyOptimisticThrow(confirmed, head.throwData, head.playerId);

  if (expected === null) {
    return null;
  }

  const acknowledged = applyScoreboardDelta(expected, ack.scoreboardDelta);

  if (acknowledged.activePlayerId !== expected.activePlayerId) {
    return null;
  }

  return confirmHead(session, acknowledged, ack.stateVersion);
}

/**
 * Applies the server's answer to the sent undo. Returns null when the answer disagrees with
 * the client, so the caller reloads the game.
 */
function applyUndoResponse(session: GameSession, ack: UndoAckResponse): GameSession | null {
  const head = session.pending[0];
  const { confirmed } = session;

  if (
    head?.kind !== "undo" ||
    !session.isHeadSent ||
    confirmed === null ||
    !ack.success ||
    ack.gameId !== confirmed.id
  ) {
    return null;
  }

  const undone = applyOptimisticUndo(confirmed);

  if (undone === null) {
    return null;
  }

  const acknowledged = applyScoreboardDelta(undone, ack.scoreboardDelta);

  if (acknowledged.activePlayerId !== undone.activePlayerId) {
    return null;
  }

  return confirmHead(session, acknowledged, ack.stateVersion);
}

/** Drops every pending op after a rejected request; the caller reloads the game next. */
function failSession(session: GameSession, recovery: ReloadRecovery): GameSession {
  return { ...session, pending: [], isHeadSent: false, recovery };
}

/**
 * Starts another reload after the server could not be reached. After a failed first load the
 * session drops the Retry state, and the caller loads the game again.
 */
function retrySession(session: GameSession): GameSession {
  if (session.recovery === "offline") {
    return { ...session, recovery: "reloading" };
  }

  return session.recovery === "loadFailed" ? { ...session, recovery: "none" } : session;
}

/** The recovery after a reload: only a reload that may have lost taps ends in the notice. */
function recoveryAfterReload(recovery: Recovery, game: GameThrowsResponse): Recovery {
  if (recovery === "none" || recovery === "resyncing") {
    return "none";
  }

  if (recovery === "checkingFinish" && game.status === "finished") {
    return "none";
  }

  return "failed";
}

function applyReloadedGame(session: GameSession, loaded: VersionedGame): GameSession {
  return {
    ...createState(loaded.game, loaded.stateVersion),
    recovery: recoveryAfterReload(session.recovery, loaded.game),
  };
}

function markSessionOffline(session: GameSession): GameSession {
  return { ...session, recovery: "offline" };
}

/** The first load failed while the store showed a copy of the game (#98). */
function markFirstLoadFailed(session: GameSession): GameSession {
  return { ...session, recovery: "loadFailed" };
}

/**
 * The server saved new settings. The out rule is part of the game's state version, and the
 * answer does not carry the new one.
 */
function applySessionSettings(session: GameSession, settings: GameSettings): GameSession {
  if (session.confirmed === null) {
    return session;
  }

  return {
    ...session,
    confirmed: {
      ...session.confirmed,
      settings: {
        startScore: settings.startScore,
        doubleOut: settings.doubleOut,
        tripleOut: settings.tripleOut,
      },
    },
    stateVersion: null,
  };
}

export interface GameSessionTransport {
  loadGame: (id: number, signal: AbortSignal) => Promise<VersionedGame>;
  recordThrow: (
    id: number,
    request: ThrowRequest,
    stateVersion: string | null,
  ) => Promise<ThrowAckResponse>;
  undoLastThrow: (id: number, stateVersion: string | null) => Promise<UndoAckResponse>;
  finishGame: (id: number, signal: AbortSignal) => Promise<GameSummaryResponse>;
}

/** Where the session hears the browser's `online` event: `window` on the page, an `EventTarget` in tests. */
type OnlineTarget = Pick<Window, "addEventListener" | "removeEventListener">;

interface Options {
  gameId: number;
  cachedGame: GameThrowsResponse | null;
  transport: GameSessionTransport;
  playSound: (sound: SoundType) => void;
  log: ClientLogger;
  onGameChange: (game: GameThrowsResponse | null) => void;
  onFinished: (summary: GameSummaryResponse) => void;
  onlineTarget: OnlineTarget;
}

export interface GameSessionView extends QueueView {
  game: GameThrowsResponse | null;
  /** The last state version the server reported, for the summary's undo. */
  stateVersion: string | null;
  isLoading: boolean;
  error: Error | null;
  isInteractionDisabled: boolean;
  isUndoDisabled: boolean;
  isSettingsDisabled: boolean;
  isFinishPending: boolean;
  finishError: string | null;
}

export interface GameSessionController {
  getView: () => GameSessionView;
  subscribe: (listener: () => void) => () => void;
  dispose: () => void;
  throwDart: (value: string | number) => void;
  undo: () => void;
  continueGame: () => void;
  undoFromOverlay: () => void;
  finishGame: () => void;
  retry: () => void;
  updateSettings: (settings: GameSettings) => void;
}

export function createGameSession(options: Options): GameSessionController {
  const { gameId, transport, playSound, log, onGameChange, onFinished, onlineTarget } = options;
  const controller = new AbortController();
  const listeners = new Set<() => void>();
  const cached = options.cachedGame;
  let state = createState(cached?.id === gameId && cached.status !== "finished" ? cached : null);
  let loading = true;
  let error: Error | null = null;
  let finishPending = false;
  let finishError: string | null = null;
  let disposed = false;
  /** Counts saved settings, so a load that started before a save keeps no version. */
  let settingsSaves = 0;
  /** The 409 `GAME_THROW_NOT_ALLOWED` a `checkingFinish` reload decides about. */
  let refusedThrowError: ClientLogDetails["error"] = null;

  // Read through a function: an await can run dispose(), and TypeScript would keep
  // the narrowing of `disposed` from a check before the await.
  function isDisposed(): boolean {
    return disposed;
  }

  function notify(): void {
    if (!disposed) {
      listeners.forEach((listener) => {
        listener();
      });
    }
  }

  function commit(next: GameSession): void {
    const previous = state;
    state = next;

    // Sending the head changes nothing on screen, so the listeners need not render again.
    if (isHeadSentOnlyChange(previous, next)) {
      reuseShownState(previous, next);

      return;
    }

    if (next.confirmed !== previous.confirmed || next.pending !== previous.pending) {
      onGameChange(getShownGame(next));
    }

    if (
      getGameSessionView(next).shouldShowFinishOverlay &&
      !getGameSessionView(previous).shouldShowFinishOverlay
    ) {
      finishPending = false;
      finishError = null;
    }

    notify();
  }

  function getView(): GameSessionView {
    const view = getGameSessionView(state);
    const game = getShownGame(state);

    return {
      ...view,
      game,
      stateVersion: state.stateVersion,
      isLoading: loading,
      error,
      isInteractionDisabled: loading || !!error || !game || !view.canThrow,
      isUndoDisabled: loading || !!error || !game || !view.canUndo,
      isSettingsDisabled: !game || !view.canOpenSettings,
      isFinishPending: finishPending,
      finishError,
      canThrow: !loading && !error && view.canThrow,
      canUndo: !loading && !error && view.canUndo,
    };
  }

  async function load(first: boolean): Promise<void> {
    if (first) {
      loading = true;
      error = null;
      notify();
    }

    const settingsSavesAtStart = settingsSaves;

    try {
      const loaded = await transport.loadGame(gameId, controller.signal);

      if (disposed) {
        return;
      }

      if (loaded.game.id !== gameId) {
        throw new Error("Game response does not match the requested game");
      }

      const wasCheckingFinish = state.recovery === "checkingFinish";
      const reloaded = applyReloadedGame(state, loaded);

      // The server read the version before the save changed the out rule.
      const next =
        settingsSaves === settingsSavesAtStart ? reloaded : { ...reloaded, stateVersion: null };

      commit(next);

      if (wasCheckingFinish && next.recovery === "failed") {
        reportRefusedThrow();
      }
    } catch (reloadError) {
      if (disposed) {
        return;
      }

      if (first) {
        const fetchError =
          reloadError instanceof Error ? reloadError : new Error("Failed to fetch game data");

        log.error("game.fetch.failed", { context: { gameId }, error: fetchError });

        if (state.confirmed !== null) {
          commit(markFirstLoadFailed(state));
        } else {
          error = fetchError;
        }
      } else {
        if (state.recovery === "checkingFinish") {
          reportRefusedThrow();
        }

        log.error("game.sync.reload.failed", { context: { gameId }, error: reloadError });
        commit(markSessionOffline(state));
      }
    } finally {
      if (!disposed && first) {
        loading = false;
        notify();
      }
    }
  }

  function recover(): void {
    commit(failSession(state, "reloading"));
    playSound("error");
    void load(false);
  }

  /** A refused throw of a game that is not finished takes the error path of any rejection. */
  function reportRefusedThrow(): void {
    log.error("game.sync.failed", {
      context: { gameId, op: "throw" },
      error: refusedThrowError,
    });
    playSound("error");
  }

  /** Reloads the game after a 409 that may need no notice; the reload decides. */
  function resync(recovery: "resyncing" | "checkingFinish"): void {
    commit(failSession(state, recovery));
    void load(false);
  }

  async function sendNext(): Promise<void> {
    for (let next = takeNextOp(state); next !== null; next = takeNextOp(state)) {
      commit(next.session);

      try {
        let applied: GameSession | null;

        if (next.op.kind === "throw") {
          const ack = await transport.recordThrow(
            gameId,
            toThrowRequest(next.op),
            state.stateVersion,
          );

          if (disposed) {
            return;
          }

          applied = applyThrowAck(state, ack);
        } else {
          const ack = await transport.undoLastThrow(gameId, state.stateVersion);

          if (disposed) {
            return;
          }

          applied = applyUndoResponse(state, ack);
        }

        if (applied === null) {
          log.warn("game.sync.ack-mismatch", { context: { gameId, op: next.op.kind } });
          recover();

          return;
        }

        commit(applied);
      } catch (syncError) {
        if (disposed) {
          return;
        }

        const context = { gameId, op: next.op.kind };

        // The game moved on since the last version this page saw, for example because this
        // request was sent twice or another device threw in between (#580).
        if (isApiErrorCode(syncError, "GAME_STATE_VERSION_MISMATCH")) {
          log.warn("game.sync.version-mismatch", { context });
          resync("resyncing");

          return;
        }

        // The server checks the status before the version, so a repeated checkout dart of a
        // game it already finished gets this code.
        if (next.op.kind === "throw" && isApiErrorCode(syncError, "GAME_THROW_NOT_ALLOWED")) {
          log.warn("game.sync.throw-not-allowed", { context });
          refusedThrowError = syncError;
          resync("checkingFinish");

          return;
        }

        log.error("game.sync.failed", { context, error: syncError });
        recover();

        return;
      }
    }
  }

  function throwDart(value: string | number): void {
    if (disposed || !getView().canThrow) {
      return;
    }

    try {
      const next = enqueueThrow(state, value);

      if (next !== null) {
        commit(next);
        void sendNext();

        return;
      }

      log.error("game.throw.missing-active-player", {
        context: { gameId, activePlayerId: getShownGame(state)?.activePlayerId ?? null },
      });
      recover();
    } catch (parseError) {
      log.error("game.throw.invalid-value", { context: { gameId }, error: parseError });
      playSound("error");
    }
  }

  function undo(): void {
    if (disposed || !getView().canUndo) {
      return;
    }

    commit(enqueueUndo(state));
    playSound("undo");
    void sendNext();
  }

  function continueGame(): void {
    if (disposed || finishPending) {
      return;
    }

    finishError = null;
    commit(closeFinishOverlay(state));
  }

  function undoFromOverlay(): void {
    if (disposed || finishPending) {
      return;
    }

    finishError = null;
    const previous = state;
    const next = undoOverlay(state);
    commit(next);

    if (next.pending !== previous.pending) {
      playSound("undo");
      void sendNext();
    }
  }

  async function finishGame(): Promise<void> {
    if (disposed || finishPending || !getGameSessionView(state).canFinishGame) {
      return;
    }

    finishPending = true;
    finishError = null;
    notify();

    try {
      const summary = await transport.finishGame(gameId, controller.signal);

      if (isDisposed()) {
        return;
      }

      onFinished(summary);
      commit(markGameFinished(state));
    } catch (finishRequestError) {
      if (isDisposed()) {
        return;
      }

      finishPending = false;
      log.error("game.finish.failed", { context: { gameId }, error: finishRequestError });
      finishError = toUserErrorMessage(
        finishRequestError,
        "Could not finish the game. Please try again.",
      );
      notify();
    }
  }

  function retry(): void {
    if (disposed) {
      return;
    }

    const first = state.recovery !== "offline";
    commit(retrySession(state));
    void load(first);
  }

  function updateSettings(settings: GameSettings): void {
    if (disposed) {
      return;
    }

    settingsSaves += 1;
    commit(applySessionSettings(state, settings));
  }

  // Only `offline` reloads by itself; retry() moves it to `reloading`, so a second event is ignored.
  function handleOnline(): void {
    if (state.recovery === "offline") {
      retry();
    }
  }

  onlineTarget.addEventListener("online", handleOnline);
  void load(true);

  return {
    getView,
    subscribe: (listener: () => void): (() => void) => {
      if (!disposed) {
        listeners.add(listener);
        listener();
      }

      return () => {
        listeners.delete(listener);
      };
    },
    dispose: (): void => {
      disposed = true;
      onlineTarget.removeEventListener("online", handleOnline);
      controller.abort();
      listeners.clear();
    },
    throwDart,
    undo,
    continueGame,
    undoFromOverlay,
    finishGame: (): void => {
      void finishGame();
    },
    retry,
    updateSettings,
  };
}
