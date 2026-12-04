import type { PlayerProps } from "@/types";

function getSafeAverage(player: PlayerProps): number {
  return player.scoreAverage ?? 0;
}

export function sortPlayerStatsByAverage(items: Array<PlayerProps>): Array<PlayerProps> {
  return [...items].sort((left, right) => {
    const byScore = getSafeAverage(right) - getSafeAverage(left);

    if (byScore !== 0) {
      return byScore;
    }

    return left.name.localeCompare(right.name, undefined, {
      sensitivity: "base",
      numeric: true,
    });
  });
}
