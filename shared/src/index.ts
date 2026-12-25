export {
  diffUtc8DateKeys,
  getBaselineDateRange,
  getPeriodBucketKey,
  isValidDateKey,
  shiftUtc8DateKey,
  toUtc8DateKey,
  type DateKey,
  type DateKeyRange,
} from "./utc8-calendar";

export {
  computeRankMetrics,
  type BaseRankEntry,
  type ComputeRankMetricsInput,
  type ComputeRankMetricsResult,
} from "./rank-metrics";

export {
  MAX_RANK_ENTRY_RECENT_STARS,
  TRAJECTORY_WINDOW_DAYS,
  extractRecentTrajectoryStars,
  findNearestTrajectoryPointIndex,
  projectTrajectorySeries,
  upsertTrajectoryPoint,
  type ProjectedTrajectoryPoint,
  type TrajectoryChartSeries,
  type TrajectoryPoint,
} from "./trajectory";

export {
  BOOKMARK_SHELVES,
  BOOKMARK_SHELF_DEFINITIONS,
  BOOKMARK_SHELF_ICON_NAMES,
  BOOKMARK_SORT_MODES,
  BOOKMARK_SORT_MODE_DEFINITIONS,
  DEFAULT_BOOKMARK_SHELF,
  createBookmarkFromRankEntry,
  createBookmarkFromRepository,
  filterBookmarks,
  filterBookmarksByShelfAndKeyword,
  formatGrowthPercentage,
  getBookmarkShelfDefinition,
  isBookmarkShelf,
  isBookmarkSortMode,
  isRepositoryCurrentlyRanked,
  mergeBookmarksWithRepositories,
  normalizeBookmarkShelf,
  sortBookmarksNewestFirst,
  sortEnrichedBookmarks,
  summarizeBookmarkPortfolio,
  type Bookmark,
  type BookmarkFilterOptions,
  type BookmarkPortfolioSummary,
  type BookmarkShelf,
  type BookmarkShelfDefinition,
  type BookmarkShelfFilter,
  type BookmarkShelfIconName,
  type BookmarkSortMode,
  type BookmarkSortModeDefinition,
  type EnrichedBookmark,
} from "./bookmarks";

export {
  ME_RECENT_READ_PREVIEW_LIMIT,
  READ_HISTORY_PAGE_STEP,
  READ_HISTORY_TIME_BUCKET_DEFINITIONS,
  READ_MARKER_RESURFACE_DAYS,
  buildReadMarkerMap,
  classifyReadMarkerTimeBucket,
  collectReadMarkerLanguages,
  createReadMarker,
  filterReadMarkerItems,
  isRankEntryRead,
  mergeReadMarkerPair,
  sortReadMarkersNewestFirst,
  type ReadHistoryTimeBucket,
  type ReadHistoryTimeBucketDefinition,
  type ReadMarker,
  type ReadMarkerFilterOptions,
  type ReadMarkerFilterableItem,
  type ReadMarkerLanguageFacet,
  type ReadMarkerMetadata,
} from "./read-markers";

export {
  DEFAULT_PINNED_LANGUAGE_SCOPES,
  movePinnedLanguageScope,
  normalizePinnedLanguageScopes,
  orderLanguageScopes,
  partitionLanguageScopes,
  pinLanguageScopeToTop,
  reorderPinnedLanguageScope,
  togglePinnedLanguageScope,
  type ReaderPreferences,
} from "./preferences";

export {
  MAX_RECENT_SEARCH_QUERIES,
  SEARCH_PAGE_SIZE,
  SEARCH_SORT_MODES,
  SEARCH_SORT_MODE_DEFINITIONS,
  buildHighlightedSlugSegments,
  buildHighlightedTextSegments,
  buildRepositorySearchIndex,
  computeSearchPagination,
  hasMoreSearchResults,
  isSearchSortMode,
  normalizeRecentSearchQueries,
  normalizeSearchQuery,
  recordRecentSearchQuery,
  type HighlightedSlugSegments,
  type HighlightedTextSegment,
  type NormalizedSearchQuery,
  type RepositorySearchIndex,
  type RepositorySearchIndexInput,
  type SearchPagination,
  type SearchSortMode,
  type SearchSortModeDefinition,
} from "./search";

export {
  NEWBORN_REPOSITORY_MAX_AGE_DAYS,
  computeRepositoryAgeDays,
  isNewbornRepository,
  normalizeIsoTimestamp,
  sanitizeHomepageUrl,
} from "./repository-lifecycle";

export {
  BOARD_SORT_MODES,
  BOARD_SORT_MODE_DEFINITIONS,
  SURGE_RATIO_PRIOR_STARS_FLOOR,
  computeSurgeRatio,
  getBoardSortModeDefinition,
  isBoardSortMode,
  isNonNegativeFiniteNumber,
  projectBoardRankEntries,
  resolveBoardFiltersForTarget,
  sortProjectedRankEntries,
  type BoardFilterResolution,
  type BoardSortMode,
  type BoardSortModeDefinition,
  type BoardViewOptions,
  type ProjectedRankEntry,
} from "./board-projection";

export {
  parseBoardRouteParams,
  resolveAdjacentArchiveDates,
  serializeBoardShareQuery,
  type AdjacentArchiveDates,
  type BoardShareState,
  type ParsedBoardRouteParams,
} from "./board-route";

export {
  computeObservatoryPulse,
  type ComputeObservatoryPulseOptions,
  type ObservatoryBeacon,
  type ObservatoryClimberBeacon,
  type ObservatoryGainBeacon,
  type ObservatoryLanguageShare,
  type ObservatoryPulse,
  type ObservatorySupernovaBeacon,
} from "./observatory-pulse";

export {
  areActivePlacementsFresh,
  formatActivePlacementLabel,
  formatBoardKeyLabel,
  getFreshActivePlacements,
  sortActiveBoardPlacements,
  type ActiveBoardPlacement,
} from "./active-placements";

import type { ActiveBoardPlacement } from "./active-placements";
import type { TrajectoryPoint } from "./trajectory";
import type { DateKey } from "./utc8-calendar";

export const PERIODS = ["daily", "weekly", "monthly"] as const;

export type Period = (typeof PERIODS)[number];

export interface PeriodDefinition {
  readonly period: Period;
  readonly label: string;
  readonly gainUnitLabel: string;
}

export const PERIOD_DEFINITIONS: readonly PeriodDefinition[] = [
  { period: "daily", label: "日榜", gainUnitLabel: "今日" },
  { period: "weekly", label: "周榜", gainUnitLabel: "本周" },
  { period: "monthly", label: "月榜", gainUnitLabel: "本月" },
];

export const LANGUAGE_SCOPE_DEFINITIONS = [
  { scope: "all", label: "全部" },
  { scope: "python", label: "Python" },
  { scope: "typescript", label: "TypeScript" },
  { scope: "javascript", label: "JavaScript" },
  { scope: "go", label: "Go" },
  { scope: "rust", label: "Rust" },
  { scope: "java", label: "Java" },
  { scope: "cpp", label: "C++" },
  { scope: "c", label: "C" },
  { scope: "csharp", label: "C#" },
  { scope: "swift", label: "Swift" },
  { scope: "kotlin", label: "Kotlin" },
  { scope: "vue", label: "Vue" },
  { scope: "shell", label: "Shell" },
  { scope: "dart", label: "Dart" },
  { scope: "php", label: "PHP" },
  { scope: "ruby", label: "Ruby" },
  { scope: "jupyter-notebook", label: "Jupyter" },
] as const;

export type LanguageScopeDefinition =
  (typeof LANGUAGE_SCOPE_DEFINITIONS)[number];

export type LanguageScope = LanguageScopeDefinition["scope"];

export type BoardKey = `${Period}:${LanguageScope}`;

export type RepositorySlug = `${string}/${string}`;

export const COLLECTIONS = {
  BOARD_LATEST: "board_latest",
  SNAPSHOTS: "snapshots",
  REPOSITORIES: "repositories",
  READER_PREFERENCES: "reader_preferences",
  READER_BOOKMARKS: "reader_bookmarks",
  READER_READ_MARKERS: "reader_read_markers",
} as const;

export const BRIEF_FRESHNESS_DAYS = 90;
const BRIEF_FRESHNESS_MS = BRIEF_FRESHNESS_DAYS * 24 * 60 * 60 * 1000;

export interface Brief {
  readonly oneLinePositioning: string;
  readonly coreHighlights: readonly string[];
  readonly typicalUseCases: readonly string[];
  readonly technologyTags: readonly string[];
  readonly generatedAt: string;
}

export function isBriefFresh(
  brief: Brief | null | undefined,
  now: Date,
): boolean {
  if (!brief) {
    return false;
  }
  const generatedAtMs = Date.parse(brief.generatedAt);
  if (Number.isNaN(generatedAtMs)) {
    return false;
  }
  const ageMs = now.getTime() - generatedAtMs;
  return ageMs >= 0 && ageMs < BRIEF_FRESHNESS_MS;
}

export interface Board {
  readonly period: Period;
  readonly languageScope: LanguageScope;
}

export interface PeriodAppearanceCounter {
  readonly count: number;
  readonly lastPeriodBucket: string;
}

export interface Repository {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly url: string;
  readonly description: string | null;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly forks: number;
  readonly openIssues?: number;
  readonly isArchived?: boolean;
  readonly license: string | null;
  readonly topics: readonly string[];
  readonly createdAt?: string | null;
  readonly pushedAt?: string | null;
  readonly homepage?: string | null;
  readonly brief: Brief | null;
  readonly searchText?: string;
  readonly searchTokens?: readonly string[];
  readonly latestRankedAt?: string;
  readonly activePlacements?: readonly ActiveBoardPlacement[];
  readonly activePlacementsCapturedAt?: string;
  readonly latestPeriodGains?: Readonly<Partial<Record<Period, number>>>;
  readonly trajectory?: readonly TrajectoryPoint[];
  readonly periodAppearances?: Readonly<
    Record<string, PeriodAppearanceCounter>
  >;
  readonly updatedAt: string;
}

export interface RankEntry {
  readonly rank: number;
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly starsGained: number;
  readonly description: string | null;
  readonly briefOneLine: string | null;
  readonly rankDelta: number | null;
  readonly isNewEntry: boolean;
  readonly consecutiveDays: number | null;
  readonly cumulativeAppearances: number | null;
  readonly createdAt?: string | null;
  readonly technologyTags?: readonly string[];
  readonly recentStars?: readonly number[];
}

export interface BoardCapture {
  readonly boardKey: BoardKey;
  readonly period: Period;
  readonly languageScope: LanguageScope;
  readonly dateKey: DateKey;
  readonly capturedAt: string;
  readonly baselineDate: DateKey | null;
  readonly isColdStart: boolean;
  readonly entries: readonly RankEntry[];
}

export interface BoardLatest extends BoardCapture {}

export interface Snapshot extends BoardCapture {
  readonly isDailyArchive: boolean;
}

export type BaselineSnapshot = Snapshot;

export const DAILY_ALL_BOARD: Board = {
  period: "daily",
  languageScope: "all",
};

// Ordered language-outer, period-inner so a broken Language Scope fails all 3 Periods consecutively.
export const ALL_TRACKED_BOARDS: readonly Board[] =
  LANGUAGE_SCOPE_DEFINITIONS.flatMap(({ scope }) =>
    PERIODS.map((period) => ({
      period,
      languageScope: scope,
    })),
  );

const PERIOD_MAP: Readonly<Record<Period, PeriodDefinition>> =
  Object.fromEntries(
    PERIOD_DEFINITIONS.map((definition) => [definition.period, definition]),
  ) as Record<Period, PeriodDefinition>;

const LANGUAGE_SCOPE_MAP: Readonly<
  Record<LanguageScope, LanguageScopeDefinition>
> = Object.fromEntries(
  LANGUAGE_SCOPE_DEFINITIONS.map((definition) => [definition.scope, definition]),
) as Record<LanguageScope, LanguageScopeDefinition>;

export function getPeriodDefinition(period: Period): PeriodDefinition {
  return PERIOD_MAP[period];
}

export function getLanguageScopeDefinition(
  scope: LanguageScope,
): LanguageScopeDefinition {
  return LANGUAGE_SCOPE_MAP[scope];
}

export function isPeriod(value: unknown): value is Period {
  return typeof value === "string" && Object.hasOwn(PERIOD_MAP, value);
}

export function isLanguageScope(value: unknown): value is LanguageScope {
  return typeof value === "string" && Object.hasOwn(LANGUAGE_SCOPE_MAP, value);
}

let trackedLanguageScopeLookup: ReadonlyMap<string, LanguageScope> | null =
  null;

function getTrackedLanguageScopeLookup(): ReadonlyMap<string, LanguageScope> {
  if (trackedLanguageScopeLookup !== null) {
    return trackedLanguageScopeLookup;
  }
  const map = new Map<string, LanguageScope>();
  for (const definition of LANGUAGE_SCOPE_DEFINITIONS) {
    if (definition.scope === "all") {
      continue;
    }
    map.set(definition.scope.toLowerCase(), definition.scope);
    map.set(definition.label.toLowerCase(), definition.scope);
  }
  map.set("jupyter notebook", "jupyter-notebook");
  trackedLanguageScopeLookup = map;
  return map;
}

export function resolveTrackedLanguageScope(
  primaryLanguage: string | null | undefined,
): LanguageScope | null {
  if (typeof primaryLanguage !== "string") {
    return null;
  }
  const normalized = primaryLanguage.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return getTrackedLanguageScopeLookup().get(normalized) ?? null;
}

export function resolvePrimaryLanguageForScope(
  scope: LanguageScope,
): string | null {
  if (scope === "all") {
    return null;
  }
  if (scope === "jupyter-notebook") {
    return "Jupyter Notebook";
  }
  return getLanguageScopeDefinition(scope).label;
}

export function makeBoardKey(board: Board): BoardKey {
  return `${board.period}:${board.languageScope}`;
}

export function normalizeRepositorySlug(
  owner: string,
  name: string,
): RepositorySlug {
  return `${owner.trim()}/${name.trim()}`;
}

export function repositoryDocId(slug: RepositorySlug): string {
  return slug.toLowerCase().replace("/", "__");
}

export function repositoryUrlFromSlug(slug: RepositorySlug): string {
  return `https://github.com/${slug}`;
}

export function snapshotDailyArchiveDocId(
  boardKey: BoardKey,
  dateKey: DateKey,
): string {
  return `${boardKey}#${dateKey}`;
}

export function snapshotFineDocId(
  boardKey: BoardKey,
  capturedAt: string,
): string {
  return `${boardKey}@${capturedAt}`;
}

export interface BoardFilterOptions {
  readonly newOnly: boolean;
}

export function filterRankEntries(
  entries: readonly RankEntry[],
  options: BoardFilterOptions,
): RankEntry[] {
  if (!options.newOnly) {
    return [...entries];
  }
  return entries.filter((entry) => entry.isNewEntry);
}
