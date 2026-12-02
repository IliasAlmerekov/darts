import type React from "react";
import barChartIcon from "@/assets/icons/bar-chart.svg";
import type { PlayerProfile } from "@/lib/player/profile";
import { ProfileBlock } from "@/shared/ui/profile-statistics";
import { ScoringTrendChart } from "../components/ScoringTrendChart";
import styles from "./PerformanceTab.module.css";

interface PerformanceTabProps {
  profile: PlayerProfile;
}

export function PerformanceTab({ profile }: PerformanceTabProps): React.JSX.Element {
  return (
    <ProfileBlock title="Scoring trend" iconSrc={barChartIcon}>
      <ScoringTrendChart points={profile.scoringTrend} isLarge />
      {profile.scoringTrend.length > 0 ? (
        <ol className={styles.averageList} aria-label="Three-dart average per game">
          {profile.scoringTrend.map((point) => (
            <li key={point.gameId} className={styles.averageItem}>
              {point.date === null ? null : `${point.date} · `}
              <span role="group" aria-label="three-dart average">
                <span aria-hidden="true">Ø AVG</span> {point.average}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </ProfileBlock>
  );
}
