import clsx from "clsx";
import styles from "./PodiumPlayerCard.module.css";
import type React from "react";

interface Props {
  name?: string;
  placement?: number | string;
  className?: string;
  rounds?: number | string;
  threeDartAverage?: number | string;
  isWinner?: boolean;
}

function PodiumPlayerCard({ ...props }: Props): React.JSX.Element {
  return (
    <div
      className={clsx(styles.podiumPlayerCard, props.className, {
        [styles.winnerCard ?? ""]: props.isWinner,
      })}
    >
      {props.isWinner ? <div className={styles.winnerBadge}>WINNER</div> : null}
      <h4 className={styles.playerName}>{props.name}</h4>
      <div className={clsx(styles.copylarge, styles.statRow, styles.color)}>
        <span>Rounds</span>
        <h4 className={styles.number}>{props.rounds}</h4>
      </div>
      <div
        className={clsx(styles.copylarge, styles.statRow, styles.color)}
        role="group"
        aria-label="three-dart average"
      >
        <span aria-hidden="true">Ø AVG</span>
        <h4 className={styles.number}>{props.threeDartAverage}</h4>
      </div>
      <div className={clsx(styles.copylarge, styles.placementRound)}>{props.placement}</div>
    </div>
  );
}

export default PodiumPlayerCard;
