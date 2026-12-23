import type { RankEntry } from "./index";
import { isRankEntryRead, type ReadMarker } from "./read-markers";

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

const BOARD_SORT_MODE_MAP: Readonly<
  Record<BoardSortMode, BoardSortModeDefinition>
> = Object.fromEntries(
  BOARD_SORT_MODE_DEFINITIONS.map((definition) => [
    definition.mode,
    definition,
  ]),
) as Record<BoardSortMode, BoardSortModeDefinition>;

export function getBoardSortModeDefinition(
  mode: BoardSortMode,
): BoardSortModeDefinition {
  return BOARD_SORT_MODE_MAP[mode];
}

export function isBoardSortMode(value: unknown): value is BoardSortMode {
  return (
    typeof value === "string" &&
    (BOARD_SORT_MODES as readonly string[]).includes(value)
  );
}

export const SURGE_RATIO_PRIOR_STARS_FLOOR = 100;

export interface BoardViewOptions {
  readonly newOnly: boolean;
  readonly hideRead: boolean;
  readonly sortMode?: BoardSortMode;
  readonly readMarkersByDocId: ReadonlyMap<string, ReadMarker>;
  readonly referenceTime: Date;
}

export interface ProjectedRankEntry {
  readonly entry: RankEntry;
  readonly isRead: boolean;
}

export function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function normalizeNonNegativeMetric(value: number): number {
  return isNonNegativeFiniteNumber(value) ? value : 0;
}

export function computeSurgeRatio(
  entry: Pick<RankEntry, "totalStars" | "starsGained">,
): number {
  const safeStarsGained = normalizeNonNegativeMetric(entry.starsGained);
  if (safeStarsGained === 0) {
    return 0;
  }

  const safeTotalStars = normalizeNonNegativeMetric(entry.totalStars);
  const priorStars = Math.max(
    safeTotalStars - safeStarsGained,
    SURGE_RATIO_PRIOR_STARS_FLOOR,
  );
  return safeStarsGained / priorStars;
}

export function compareByNativeRank(left: RankEntry, right: RankEntry): number {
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

    const gainDiff =
      normalizeNonNegativeMetric(right.entry.starsGained) -
      normalizeNonNegativeMetric(left.entry.starsGained);
    if (gainDiff !== 0) {
      return gainDiff;
    }

    return compareByNativeRank(left.entry, right.entry);
  });
}

export interface BoardFilterResolution {
  readonly newOnly: boolean;
  readonly hideRead: boolean;
  readonly changed: boolean;
}

export function resolveBoardFiltersForTarget(
  entry: RankEntry,
  options: Omit<BoardViewOptions, "sortMode">,
): BoardFilterResolution {
  const blockedByNewOnly = options.newOnly && entry.isNewEntry !== true;
  const blockedByHideRead =
    options.hideRead &&
    isRankEntryRead(entry, options.readMarkersByDocId, options.referenceTime);
  const nextNewOnly = blockedByNewOnly ? false : options.newOnly;
  const nextHideRead = blockedByHideRead ? false : options.hideRead;
  return {
    newOnly: nextNewOnly,
    hideRead: nextHideRead,
    changed: nextNewOnly !== options.newOnly || nextHideRead !== options.hideRead,
  };
}

export function projectBoardRankEntries(
  entries: readonly RankEntry[],
  options: BoardViewOptions,
): ProjectedRankEntry[] {
  const projected: ProjectedRankEntry[] = [];

  for (const entry of entries) {
    if (options.newOnly && entry.isNewEntry !== true) {
      continue;
    }

    const isRead = isRankEntryRead(
      entry,
      options.readMarkersByDocId,
      options.referenceTime,
    );
    if (options.hideRead && isRead) {
      continue;
    }

    projected.push({ entry, isRead });
  }

  return sortProjectedRankEntries(projected, options.sortMode ?? "official");
}
