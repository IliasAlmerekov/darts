import type {
  GameSummaryResponse,
  GameThrowsResponse,
  ThrowAckResponse,
  ThrowRequest,
  UndoAckResponse,
  VersionedGame,
} from "@/shared/api/game";

type Step<T> = T | Error | Promise<T> | (() => Promise<T>);

function scoreboardDelta(game: GameThrowsResponse): ThrowAckResponse["scoreboardDelta"] {
  return {
    changedPlayers: game.players.map((player) => ({
      playerId: player.id,
      name: player.name,
      score: player.score,
      position: player.position,
      placement: player.placement,
      isActive: player.isActive,
      isGuest: player.isGuest,
      isBust: player.isBust,
    })),
    winnerId: game.winnerId,
    status: game.status,
    currentRound: game.currentRound,
  };
}

function scriptedThrowAck(gameId: number, game: GameThrowsResponse): ThrowAckResponse {
  return {
    type: "ack",
    success: true,
    gameId,
    stateVersion: "scripted",
    throw: null,
    scoreboardDelta: scoreboardDelta(game),
    serverTs: "2026-01-01T00:00:00Z",
  };
}

function scriptedUndoAck(gameId: number, game: GameThrowsResponse): UndoAckResponse {
  return {
    type: "ack",
    success: true,
    gameId,
    stateVersion: "scripted",
    scoreboardDelta: scoreboardDelta(game),
    serverTs: "2026-01-01T00:00:00Z",
  };
}

async function take<T extends GameThrowsResponse | GameSummaryResponse>(
  steps: Array<Step<T>>,
  name: string,
): Promise<T> {
  const step = steps.shift();

  if (step === undefined) {
    throw new Error(`No scripted ${name} response`);
  }

  if (step instanceof Error) {
    throw step;
  }

  return step instanceof Function ? step() : step;
}

interface ScriptedGameBackend {
  loads: Array<Step<GameThrowsResponse>>;
  throws: Array<Step<GameThrowsResponse>>;
  undos: Array<Step<GameThrowsResponse>>;
  finishes: Array<Step<GameSummaryResponse>>;
  requests: Array<{
    kind: "load" | "throw" | "undo" | "finish";
    gameId: number;
    throwData?: ThrowRequest;
  }>;
  loadGame: (gameId: number, signal: AbortSignal) => Promise<VersionedGame>;
  recordThrow: (gameId: number, throwData: ThrowRequest) => Promise<ThrowAckResponse>;
  undoLastThrow: (gameId: number) => Promise<UndoAckResponse>;
  finishGame: (gameId: number, signal: AbortSignal) => Promise<GameSummaryResponse>;
}

export function createScriptedGameBackend(): ScriptedGameBackend {
  const loads: Array<Step<GameThrowsResponse>> = [];
  const throws: Array<Step<GameThrowsResponse>> = [];
  const undos: Array<Step<GameThrowsResponse>> = [];
  const finishes: Array<Step<GameSummaryResponse>> = [];

  const requests: Array<{
    kind: "load" | "throw" | "undo" | "finish";
    gameId: number;
    throwData?: ThrowRequest;
  }> = [];

  return {
    loads,
    throws,
    undos,
    finishes,
    requests,
    async loadGame(gameId: number, _signal: AbortSignal): Promise<VersionedGame> {
      requests.push({ kind: "load", gameId });

      return { game: await take(loads, "load"), stateVersion: null };
    },
    async recordThrow(gameId: number, throwData: ThrowRequest): Promise<ThrowAckResponse> {
      requests.push({ kind: "throw", gameId, throwData });
      const game = await take(throws, "throw");

      return scriptedThrowAck(gameId, game);
    },
    async undoLastThrow(gameId: number): Promise<UndoAckResponse> {
      requests.push({ kind: "undo", gameId });
      const game = await take(undos, "undo");

      return scriptedUndoAck(gameId, game);
    },
    async finishGame(gameId: number, _signal: AbortSignal): Promise<GameSummaryResponse> {
      requests.push({ kind: "finish", gameId });

      return take(finishes, "finish");
    },
  };
}
