import clsx from "clsx";
import styles from "./StartPageSkeleton.module.css";
import type React from "react";

export default function StartPageSkeleton(): React.JSX.Element {
  return (
    <div className={styles.main}>
      <div className={styles.start}>
        <div className={clsx(styles.navigation, styles.skeletonNav)}></div>

        <div className={styles.existingPlayerList}>
          <div className={styles.header}>
            <div className={clsx(styles.skeleton, styles.skeletonTitleLeft)}></div>
          </div>
          <div className={styles.bottom}>
            <div className={clsx(styles.skeleton, styles.skeletonButton)}></div>
          </div>
        </div>

        <div className={styles.addedPlayerList}>
          <div className={styles.headerSelectedPlayers}>
            <div className={clsx(styles.skeleton, styles.skeletonTitle)}></div>
            <div className={clsx(styles.skeleton, styles.skeletonCount)}></div>
          </div>
          <div className={styles.selectedPlayerListScroll}>
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className={clsx(styles.skeleton, styles.skeletonPlayerItem)}></div>
            ))}
          </div>
          <div className={styles.startBtn}>
            <div className={clsx(styles.skeleton, styles.skeletonStartButton)}></div>
          </div>
        </div>
      </div>
    </div>
  );
}
