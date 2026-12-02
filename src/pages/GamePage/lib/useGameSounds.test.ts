// @vitest-environment jsdom

const playSoundMock = vi.hoisted(() => vi.fn());

vi.mock("@/shared/services/browser/soundPlayer", () => ({
  playSound: (sound: string) => playSoundMock(sound),
}));

import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useGameSounds } from "./useGameSounds";
import type { GameThrowsResponse, PlayerThrow } from "@/shared/api/game";

type PlayerOverrides = Partial<GameThrowsResponse["players"][number]> & {
  throws?: PlayerThrow[];
  historyThrows?: PlayerThrow[][];
};

function createGame(overrides: Partial<GameThrowsResponse> = {}): GameThrowsResponse {
  return {
    type: "full-state",
    id: 1,
    status: "started",
    currentRound: 1,
    activePlayerId: 1,
    currentThrowCount: 0,
    winnerId: null,
    settings: {
      startScore: 301,
      doubleOut: false,
      tripleOut: false,
    },
    players: [
      createPlayer({ id: 1, name: "Alice", isActive: true }),
      createPlayer({ id: 2, name: "Bob" }),
    ],
    ...overrides,
  };
}

function createPlayer(overrides: PlayerOverrides): GameThrowsResponse["players"][number] {
  const { throws, historyThrows, ...rest } = overrides;

  return {
    id: 1,
    name: "Player",
    score: 301,
    isActive: false,
    isBust: false,
    isGuest: false,
    position: null,
    placement: null,
    throwsInCurrentRound: throws?.length ?? 0,
    currentRoundThrows: throws ?? [],
    roundHistory: (historyThrows ?? []).map((roundThrows, index) => ({
      round: index + 1,
      throws: roundThrows,
    })),
    ...rest,
  };
}

interface SoundsHookProps {
  game: GameThrowsResponse | null;
}

describe("useGameSounds", () => {
  beforeEach(() => {
    playSoundMock.mockReset();
  });

  it("should not play a sound when it is the first snapshot or data becomes null", () => {
    const initialGame = createGame();

    const { rerender } = renderHook<void, SoundsHookProps>(({ game }) => useGameSounds(game), {
      initialProps: { game: null },
    });

    rerender({ game: initialGame });
    rerender({ game: null });
    rerender({ game: createGame() });

    expect(playSoundMock).not.toHaveBeenCalled();
  });

  it("should play win sound once when the game gets a winner", () => {
    const initialGame = createGame();

    const finishedGame = createGame({
      status: "finished",
      winnerId: 2,
      players: [
        createPlayer({ id: 1, name: "Alice", isActive: false }),
        createPlayer({ id: 2, name: "Bob", isActive: true }),
      ],
    });

    const { rerender } = renderHook(
      ({ game }: { game: GameThrowsResponse | null }) => useGameSounds(game),
      {
        initialProps: { game: initialGame },
      },
    );

    rerender({ game: finishedGame });
    rerender({ game: finishedGame });

    expect(playSoundMock).toHaveBeenCalledTimes(1);
    expect(playSoundMock).toHaveBeenCalledWith("win");
  });

  it("should play error sound when a player transitions into bust state", () => {
    const initialGame = createGame({
      players: [
        createPlayer({ id: 1, name: "Alice", isActive: true }),
        createPlayer({ id: 2, name: "Bob" }),
      ],
    });

    const bustGame = createGame({
      players: [
        createPlayer({ id: 1, name: "Alice", isActive: true, isBust: true }),
        createPlayer({ id: 2, name: "Bob" }),
      ],
    });

    const { rerender } = renderHook(
      ({ game }: { game: GameThrowsResponse | null }) => useGameSounds(game),
      {
        initialProps: { game: initialGame },
      },
    );

    rerender({ game: bustGame });

    expect(playSoundMock).toHaveBeenCalledWith("error");
  });

  it("should play throw sound when throw history increases", () => {
    const initialGame = createGame({
      currentThrowCount: 1,
      players: [
        createPlayer({
          id: 1,
          name: "Alice",
          isActive: true,
          throws: [{ value: 20, isDouble: false, isTriple: false, isBust: false }],
        }),
        createPlayer({ id: 2, name: "Bob" }),
      ],
    });

    const updatedGame = createGame({
      currentThrowCount: 2,
      players: [
        createPlayer({
          id: 1,
          name: "Alice",
          isActive: true,
          throws: [
            { value: 20, isDouble: false, isTriple: false, isBust: false },
            { value: 18, isDouble: false, isTriple: false, isBust: false },
          ],
        }),
        createPlayer({ id: 2, name: "Bob" }),
      ],
    });

    const { rerender } = renderHook(
      ({ game }: { game: GameThrowsResponse | null }) => useGameSounds(game),
      {
        initialProps: { game: initialGame },
      },
    );

    rerender({ game: updatedGame });

    expect(playSoundMock).toHaveBeenCalledWith("throw");
  });

  it("should use the fallback detector when backend only changes counters and active player", () => {
    const initialGame = createGame({
      currentThrowCount: 2,
      activePlayerId: 1,
      currentRound: 1,
      players: [
        createPlayer({ id: 1, name: "Alice", isActive: true, throwsInCurrentRound: 2 }),
        createPlayer({ id: 2, name: "Bob", isActive: false }),
      ],
    });

    const updatedGame = createGame({
      currentThrowCount: 0,
      activePlayerId: 2,
      currentRound: 2,
      players: [
        createPlayer({ id: 1, name: "Alice", isActive: false, throwsInCurrentRound: 2 }),
        createPlayer({ id: 2, name: "Bob", isActive: true }),
      ],
    });

    const { rerender } = renderHook(
      ({ game }: { game: GameThrowsResponse | null }) => useGameSounds(game),
      {
        initialProps: { game: initialGame },
      },
    );

    rerender({ game: updatedGame });

    expect(playSoundMock).toHaveBeenCalledWith("throw");
  });

  it("should not play a sound when undo-like corrections do not increase total throws", () => {
    const initialGame = createGame({
      currentThrowCount: 2,
      activePlayerId: 1,
      currentRound: 1,
      players: [
        createPlayer({
          id: 1,
          name: "Alice",
          isActive: true,
          throws: [
            { value: 20, isDouble: false, isTriple: false, isBust: false },
            { value: 20, isDouble: false, isTriple: false, isBust: false },
          ],
        }),
        createPlayer({ id: 2, name: "Bob" }),
      ],
    });

    const correctedGame = createGame({
      currentThrowCount: 2,
      activePlayerId: 1,
      currentRound: 1,
      players: [
        createPlayer({
          id: 1,
          name: "Alice",
          isActive: true,
          throws: [{ value: 20, isDouble: false, isTriple: false, isBust: false }],
        }),
        createPlayer({ id: 2, name: "Bob" }),
      ],
    });

    const { rerender } = renderHook(
      ({ game }: { game: GameThrowsResponse | null }) => useGameSounds(game),
      {
        initialProps: { game: initialGame },
      },
    );

    rerender({ game: correctedGame });

    expect(playSoundMock).not.toHaveBeenCalled();
  });
});
