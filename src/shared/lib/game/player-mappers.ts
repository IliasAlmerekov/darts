import type { BackendPlayer, BackendRoundHistory } from "@/shared/api/game";
import type { UIPlayer, UIRound } from "@/types";

function mapThrowsToRound(throws: BackendRoundHistory["throws"]): UIRound {
  const round: UIRound = {};
  const [throw1, throw2, throw3] = throws;

  if (throw1) {
    round.throw1 = throw1.value;

    round.throw1IsBust = throw1.isBust;

    if (throw1.isDouble) {
      round.throw1IsDouble = true;
    }

    if (throw1.isTriple) {
      round.throw1IsTriple = true;
    }
  }

  if (throw2) {
    round.throw2 = throw2.value;

    round.throw2IsBust = throw2.isBust;

    if (throw2.isDouble) {
      round.throw2IsDouble = true;
    }

    if (throw2.isTriple) {
      round.throw2IsTriple = true;
    }
  }

  if (throw3) {
    round.throw3 = throw3.value;

    round.throw3IsBust = throw3.isBust;

    if (throw3.isDouble) {
      round.throw3IsDouble = true;
    }

    if (throw3.isTriple) {
      round.throw3IsTriple = true;
    }
  }

  if (throws.length > 0) {
    round.isRoundBust = throws.some((throwData) => throwData.isBust);
  }

  return round;
}

function mapRoundHistory(roundHistory: Array<BackendRoundHistory>): Array<UIRound> {
  if (!Array.isArray(roundHistory)) {
    return [];
  }

  const rounds: Array<UIRound> = [];

  roundHistory.forEach((roundData, index) => {
    const throws = roundData.throws;
    const mappedRound = mapThrowsToRound(throws);

    const roundNumber =
      roundData.round !== undefined && roundData.round > 0 ? roundData.round : index + 1;

    rounds[roundNumber - 1] = mappedRound;
  });

  return rounds;
}

function mapCurrentRound(currentRoundThrows: BackendPlayer["currentRoundThrows"]): UIRound {
  if (!Array.isArray(currentRoundThrows)) {
    return {};
  }

  return mapThrowsToRound(currentRoundThrows);
}

function hasAnyThrow(round: UIRound): boolean {
  return (
    round.throw1 !== undefined ||
    round.throw2 !== undefined ||
    round.throw3 !== undefined ||
    round.throw1IsBust !== undefined ||
    round.throw2IsBust !== undefined ||
    round.throw3IsBust !== undefined
  );
}

function mapPlayerToUI(
  player: BackendPlayer,
  index: number,
  currentRoundNumber?: number,
): UIPlayer {
  const rounds = mapRoundHistory(player.roundHistory);
  const currentRoundData = mapCurrentRound(player.currentRoundThrows);

  const shouldPlaceCurrentRound =
    currentRoundNumber !== undefined && currentRoundNumber > 0 && hasAnyThrow(currentRoundData);

  if (shouldPlaceCurrentRound) {
    rounds[currentRoundNumber - 1] = currentRoundData;
  } else {
    rounds.push(currentRoundData);
  }

  return {
    id: player.id,
    name: player.name,
    score: player.score,
    isActive: player.isActive,
    isBust: player.isBust,
    position: player.position,
    placement: player.placement,
    index,
    rounds,
    isPlaying: player.score > 0,
    throwCount: player.throwsInCurrentRound,
  };
}

export function mapPlayersToUI(
  players: Array<BackendPlayer>,
  currentRoundNumber?: number,
): Array<UIPlayer> {
  return players.map((player, index) => mapPlayerToUI(player, index, currentRoundNumber));
}

export function getFinishedPlayers(players: Array<UIPlayer>): Array<UIPlayer> {
  return players
    .filter((p) => p.score === 0)
    .sort((a, b) => {
      if (a.placement === null && b.placement === null) {
        return 0;
      }

      if (a.placement === null) {
        return 1;
      }

      if (b.placement === null) {
        return -1;
      }

      return a.placement - b.placement;
    });
}
