import type { RankEntry } from "./index";
import type { ProjectedRankEntry } from "./read-markers";

export const BOARD_SORT_MODES = [
  "official",
  "starsGained",
  "surgeRatio",
] as const;

export type BoardSortMode = (typeof BOARD_SORT_MODES)[number];

export interface BoardSortModeDefinition {
  readonly mode: BoardSortMode;
  readonly label: string;
}

export const BOARD_SORT_MODE_DEFINITIONS: readonly BoardSortModeDefinition[] = [
  { mode: "official", label: "官方热度" },
  { mode: "starsGained", label: "增量峰值" },
  { mode: "surgeRatio", label: "超新星倍率" },
];

export const SURGE_RATIO_PRIOR_STARS_FLOOR = 100;

export function computeSurgeRatio(
  entry: Pick<RankEntry, "totalStars" | "starsGained">,
): number {
  const safeStarsGained = Number.isFinite(entry.starsGained)
    ? Math.max(0, entry.starsGained)
    : 0;
  if (safeStarsGained === 0) {
    return 0;
  }

  const safeTotalStars = Number.isFinite(entry.totalStars)
    ? Math.max(0, entry.totalStars)
    : 0;
  const priorStars = Math.max(
    safeTotalStars - safeStarsGained,
    SURGE_RATIO_PRIOR_STARS_FLOOR,
  );
  return safeStarsGained / priorStars;
}

function compareByNativeRank(left: RankEntry, right: RankEntry): number {
  if (left.rank !== right.rank) {
    return left.rank - right.rank;
  }
  return left.slug.localeCompare(right.slug);
}

export function sortProjectedRankEntries(
  projectedEntries: readonly ProjectedRankEntry[],
  sortMode: BoardSortMode,
): ProjectedRankEntry[] {
  return [...projectedEntries].sort((left, right) => {
    if (sortMode === "official") {
      return compareByNativeRank(left.entry, right.entry);
    }

    if (sortMode === "surgeRatio") {
      const surgeDiff =
        computeSurgeRatio(right.entry) - computeSurgeRatio(left.entry);
      if (surgeDiff !== 0) {
        return surgeDiff;
      }
    }

    const gainDiff = right.entry.starsGained - left.entry.starsGained;
    if (gainDiff !== 0) {
      return gainDiff;
    }

    return compareByNativeRank(left.entry, right.entry);
  });
}
