import React from "react";
import clsx from "clsx";
import type { GameMode } from "@/types";
import type { WinnerPlayerProps } from "@/types";
import { getPlayerThrowsDisplay } from "./playerThrowsDisplay.logic";
import GamePlayerItem from "./GamePlayerItem";
import { useScrollToActivePlayer } from "./useScrollToActivePlayer";
import styles from "./GamePlayerItem.module.css";

interface GamePlayerItemListProps {
  userMap: Array<WinnerPlayerProps>;
  round: number;
  mode?: GameMode;
  gameFinished?: boolean;
}

function GamePlayerItemListComponent({
  userMap,
  round,
  mode,
  gameFinished = false,
}: GamePlayerItemListProps): React.JSX.Element {
  const activePlayerElementRef = useScrollToActivePlayer(userMap);

  return (
    <>
      {userMap.map((item: WinnerPlayerProps) => {
        // A checkout suggestion needs the score and throw count of a player still in a running game.
        const suggestsCheckout = item.isPlaying !== false && !gameFinished && mode !== undefined;

        return (
          <GamePlayerItem
            className={clsx(styles.gamePlayerItem, {
              [styles.activePlayer ?? ""]: item.isActive,
              [styles.finished ?? ""]: item.isPlaying === false,
            })}
            key={item.id}
            name={item.name}
            isActive={item.isActive}
            value={item.score}
            throwSlots={getPlayerThrowsDisplay({
              currentRound: item.rounds[round - 1],
              previousRound: item.rounds[round - 2],
              isActive: item.isActive,
              isBust: item.isBust,
              score: suggestsCheckout ? item.score : undefined,
              throwCount: suggestsCheckout ? item.throwCount : undefined,
              mode: suggestsCheckout ? mode : undefined,
            })}
            isPlaying={item.isPlaying}
            {...(item.isActive ? { id: "playerid", itemRef: activePlayerElementRef } : {})}
          />
        );
      })}
    </>
  );
}

export default React.memo(
  GamePlayerItemListComponent,
  (previousProps, nextProps) =>
    previousProps.round === nextProps.round &&
    previousProps.userMap === nextProps.userMap &&
    previousProps.mode === nextProps.mode &&
    previousProps.gameFinished === nextProps.gameFinished,
);
