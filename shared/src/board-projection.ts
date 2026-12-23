import {
  DAILY_ALL_BOARD,
  PERIODS,
  isLanguageScope,
  type DateKey,
  type LanguageScope,
  type Period,
  type RankEntry,
} from "./index";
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
  { mode: "starsGained", label: "涨星最多" },
  { mode: "surgeRatio", label: "黑马倍率" },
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

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDateKey(value: string): value is DateKey {
  if (!DATE_KEY_PATTERN.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number.parseInt(yearStr!, 10);
  const month = Number.parseInt(monthStr!, 10);
  const day = Number.parseInt(dayStr!, 10);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day
  );
}

function safeDecodeRouteParam(raw: string | undefined): string {
  if (typeof raw !== "string" || raw.length === 0) {
    return "";
  }
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export interface BoardShareState {
  readonly period: Period;
  readonly languageScope: LanguageScope;
  readonly sortMode: BoardSortMode;
  readonly selectedDate: DateKey | "";
}

export interface ParsedBoardRouteParams extends BoardShareState {
  readonly hasExplicitScope: boolean;
}

export function serializeBoardShareQuery(state: BoardShareState): string {
  const parts: string[] = [
    `period=${encodeURIComponent(state.period)}`,
    `scope=${encodeURIComponent(state.languageScope)}`,
    `sort=${encodeURIComponent(state.sortMode)}`,
  ];
  if (state.selectedDate && isValidCalendarDateKey(state.selectedDate)) {
    parts.push(`date=${encodeURIComponent(state.selectedDate)}`);
  }
  return parts.join("&");
}

export function parseBoardRouteParams(
  options: Record<string, string | undefined> | undefined,
  todayDateKey: DateKey,
): ParsedBoardRouteParams {
  const requestedPeriod = safeDecodeRouteParam(options?.period);
  const requestedScope = safeDecodeRouteParam(options?.scope);
  const requestedSort = safeDecodeRouteParam(options?.sort);
  const requestedDate = safeDecodeRouteParam(options?.date);

  const period: Period =
    requestedPeriod && (PERIODS as readonly string[]).includes(requestedPeriod)
      ? (requestedPeriod as Period)
      : DAILY_ALL_BOARD.period;
  const hasExplicitScope = isLanguageScope(requestedScope);
  const languageScope: LanguageScope = hasExplicitScope
    ? requestedScope
    : DAILY_ALL_BOARD.languageScope;
  const sortMode: BoardSortMode = isBoardSortMode(requestedSort)
    ? requestedSort
    : "official";
  const selectedDate: DateKey | "" =
    isValidCalendarDateKey(requestedDate) && requestedDate < todayDateKey
      ? requestedDate
      : "";

  return {
    period,
    languageScope,
    sortMode,
    selectedDate,
    hasExplicitScope,
  };
}
