import {
  formatActivePlacementLabel,
  getFreshActivePlacements,
} from "./active-placements";
import {
  isNonNegativeFiniteNumber,
  normalizeNonNegativeMetric,
} from "./board-projection";
import {
  repositoryDocId,
  type LanguageScope,
  type Period,
  type RankEntry,
  type Repository,
  type RepositorySlug,
} from "./index";
import {
  isTimestampAtOrAfterWatermark,
  normalizeIsoTimestamp,
} from "./repository-lifecycle";

export const BOOKMARK_SHELVES = ["try", "in-use", "study", "watch"] as const;

export type BookmarkShelf = (typeof BOOKMARK_SHELVES)[number];

export const DEFAULT_BOOKMARK_SHELF: BookmarkShelf = "watch";

export const BOOKMARK_SHELF_ICON_NAMES = [
  "bolt",
  "tool",
  "book",
  "radar",
] as const;

export type BookmarkShelfIconName = (typeof BOOKMARK_SHELF_ICON_NAMES)[number];

export interface BookmarkShelfDefinition {
  readonly shelf: BookmarkShelf;
  readonly iconName: BookmarkShelfIconName;
  readonly label: string;
  readonly description: string;
}

export const BOOKMARK_SHELF_DEFINITIONS: readonly BookmarkShelfDefinition[] = [
  {
    shelf: "try",
    iconName: "bolt",
    label: "待试用",
    description: "本地跑通或体验核心功能",
  },
  {
    shelf: "in-use",
    iconName: "tool",
    label: "主力在用",
    description: "已纳入日常工具链或项目依赖",
  },
  {
    shelf: "study",
    iconName: "book",
    label: "研读源码",
    description: "拆解架构设计与实现细节",
  },
  {
    shelf: "watch",
    iconName: "radar",
    label: "持续观察",
    description: "默认状态，持续追踪星标与迭代",
  },
];

const BOOKMARK_SHELF_MAP: Readonly<Record<BookmarkShelf, BookmarkShelfDefinition>> =
  Object.fromEntries(
    BOOKMARK_SHELF_DEFINITIONS.map((definition) => [
      definition.shelf,
      definition,
    ]),
  ) as Record<BookmarkShelf, BookmarkShelfDefinition>;

export function isBookmarkShelf(value: unknown): value is BookmarkShelf {
  return typeof value === "string" && Object.hasOwn(BOOKMARK_SHELF_MAP, value);
}

export function normalizeBookmarkShelf(value: unknown): BookmarkShelf {
  return isBookmarkShelf(value) ? value : DEFAULT_BOOKMARK_SHELF;
}

export function getBookmarkShelfDefinition(
  shelf: BookmarkShelf,
): BookmarkShelfDefinition {
  return BOOKMARK_SHELF_MAP[shelf];
}

export const BOOKMARK_SORT_MODES = ["delta", "recent", "stars"] as const;

export type BookmarkSortMode = (typeof BOOKMARK_SORT_MODES)[number];

export interface BookmarkSortModeDefinition {
  readonly mode: BookmarkSortMode;
  readonly label: string;
}

export const BOOKMARK_SORT_MODE_DEFINITIONS: readonly BookmarkSortModeDefinition[] =
  [
    { mode: "delta", label: "按涨幅" },
    { mode: "recent", label: "按时间" },
    { mode: "stars", label: "总星标" },
  ];

export function isBookmarkSortMode(value: unknown): value is BookmarkSortMode {
  return (
    typeof value === "string" &&
    (BOOKMARK_SORT_MODES as readonly string[]).includes(value)
  );
}

export interface Bookmark {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly initialStars?: number;
  readonly shelf?: BookmarkShelf;
  readonly description: string | null;
  readonly briefOneLine: string | null;
  readonly technologyTags: readonly string[];
  readonly bookmarkedAt: string;
}

export interface EnrichedBookmark extends Bookmark {
  readonly isCurrentlyRanked: boolean;
  readonly isArchived: boolean;
  readonly topPlacementLabel: string;
  readonly topPlacementPeriod: Period | null;
  readonly topPlacementLanguageScope: LanguageScope | null;
  readonly initialStars: number;
  readonly shelf: BookmarkShelf;
  readonly starsDeltaSinceBookmark: number;
  readonly starsGrowthPct: number | null;
  readonly latestRankedAt: string | null;
}

export interface BookmarkPortfolioSummary {
  readonly totalCount: number;
  readonly rankedCount: number;
  readonly totalWitnessedStarsDelta: number;
  readonly shelfCounts: Readonly<Record<BookmarkShelf, number>>;
}

function resolveBookmarkInitialStars(
  bookmark: Pick<Bookmark, "initialStars" | "totalStars">,
): number {
  if (isNonNegativeFiniteNumber(bookmark.initialStars)) {
    return bookmark.initialStars;
  }
  return normalizeNonNegativeMetric(bookmark.totalStars);
}

export function createBookmarkFromRepository(
  repository: Repository,
  bookmarkedAt: string,
  shelf: BookmarkShelf = DEFAULT_BOOKMARK_SHELF,
): Bookmark {
  const safeTotalStars = normalizeNonNegativeMetric(repository.totalStars);
  return {
    slug: repository.slug,
    owner: repository.owner,
    name: repository.name,
    primaryLanguage: repository.primaryLanguage,
    totalStars: safeTotalStars,
    initialStars: safeTotalStars,
    shelf: normalizeBookmarkShelf(shelf),
    description: repository.description,
    briefOneLine: repository.brief?.oneLinePositioning ?? null,
    technologyTags: repository.brief?.technologyTags ?? [],
    bookmarkedAt,
  };
}

export function createBookmarkFromRankEntry(
  entry: RankEntry,
  bookmarkedAt: string,
  shelf: BookmarkShelf = DEFAULT_BOOKMARK_SHELF,
): Bookmark {
  const safeTotalStars = normalizeNonNegativeMetric(entry.totalStars);
  return {
    slug: entry.slug,
    owner: entry.owner,
    name: entry.name,
    primaryLanguage: entry.primaryLanguage,
    totalStars: safeTotalStars,
    initialStars: safeTotalStars,
    shelf: normalizeBookmarkShelf(shelf),
    description: entry.description,
    briefOneLine: entry.briefOneLine,
    technologyTags: entry.technologyTags ? [...entry.technologyTags] : [],
    bookmarkedAt,
  };
}

export function isRepositoryCurrentlyRanked(
  latestRankedAt: string | undefined,
  latestCycleCapturedAt: string | null,
): boolean {
  return isTimestampAtOrAfterWatermark(latestRankedAt, latestCycleCapturedAt);
}

export function sortBookmarksNewestFirst<T extends Pick<Bookmark, "slug" | "bookmarkedAt">>(
  bookmarks: readonly T[],
): T[] {
  return [...bookmarks].sort(compareBookmarksRecentFirst);
}

function compareBookmarksRecentFirst(
  a: Pick<Bookmark, "slug" | "bookmarkedAt">,
  b: Pick<Bookmark, "slug" | "bookmarkedAt">,
): number {
  const timeOrder = b.bookmarkedAt.localeCompare(a.bookmarkedAt);
  if (timeOrder !== 0) {
    return timeOrder;
  }
  return a.slug.localeCompare(b.slug);
}

export function sortEnrichedBookmarks(
  bookmarks: readonly EnrichedBookmark[],
  sortMode: BookmarkSortMode,
): EnrichedBookmark[] {
  if (sortMode === "recent") {
    return sortBookmarksNewestFirst(bookmarks);
  }

  const getMetric =
    sortMode === "delta"
      ? (bookmark: EnrichedBookmark) => bookmark.starsDeltaSinceBookmark
      : (bookmark: EnrichedBookmark) => bookmark.totalStars;

  return [...bookmarks].sort((a, b) => {
    const metricDiff =
      normalizeNonNegativeMetric(getMetric(b)) -
      normalizeNonNegativeMetric(getMetric(a));
    if (metricDiff !== 0) {
      return metricDiff;
    }
    return compareBookmarksRecentFirst(a, b);
  });
}

export function mergeBookmarksWithRepositories(
  bookmarks: readonly Bookmark[],
  repositoriesByDocId: ReadonlyMap<string, Repository>,
  latestCycleCapturedAt: string | null,
): EnrichedBookmark[] {
  const dedupedByDocId = new Map<string, Bookmark>();

  for (const bookmark of bookmarks) {
    const docId = repositoryDocId(bookmark.slug);
    const existing = dedupedByDocId.get(docId);
    if (!existing || bookmark.bookmarkedAt > existing.bookmarkedAt) {
      dedupedByDocId.set(docId, bookmark);
    }
  }

  const merged: EnrichedBookmark[] = [];
  for (const [docId, bookmark] of dedupedByDocId.entries()) {
    const repository = repositoriesByDocId.get(docId);
    const baselineStars = resolveBookmarkInitialStars(bookmark);
    const latestStars = normalizeNonNegativeMetric(
      repository ? repository.totalStars : bookmark.totalStars,
    );
    const starsDeltaSinceBookmark = Math.max(0, latestStars - baselineStars);
    const starsGrowthPct =
      baselineStars > 0 ? (starsDeltaSinceBookmark / baselineStars) * 100 : null;
    const latestRankedAt = normalizeIsoTimestamp(repository?.latestRankedAt);
    const shelf = normalizeBookmarkShelf(bookmark.shelf);
    const base = repository
      ? createBookmarkFromRepository(repository, bookmark.bookmarkedAt, shelf)
      : bookmark;

    const freshPlacements = getFreshActivePlacements(
      repository,
      latestCycleCapturedAt,
    );
    const topPlacement = freshPlacements[0];
    const topPlacementLabel = topPlacement
      ? formatActivePlacementLabel(topPlacement)
      : "";
    const isCurrentlyRanked =
      freshPlacements.length > 0 ||
      isRepositoryCurrentlyRanked(
        repository?.latestRankedAt,
        latestCycleCapturedAt,
      );

    merged.push({
      ...base,
      totalStars: latestStars,
      initialStars: baselineStars,
      shelf,
      isCurrentlyRanked,
      isArchived: repository?.isArchived === true,
      topPlacementLabel,
      topPlacementPeriod: topPlacement?.period ?? null,
      topPlacementLanguageScope: topPlacement?.languageScope ?? null,
      starsDeltaSinceBookmark,
      starsGrowthPct,
      latestRankedAt,
    });
  }

  return sortBookmarksNewestFirst(merged);
}

export function filterBookmarks(
  bookmarks: readonly EnrichedBookmark[],
  keyword: string,
): EnrichedBookmark[] {
  const tokens = keyword
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    return [...bookmarks];
  }

  return bookmarks.filter((bookmark) => {
    const haystack = [
      bookmark.slug,
      bookmark.primaryLanguage ?? "",
      bookmark.briefOneLine ?? "",
      bookmark.description ?? "",
      ...bookmark.technologyTags,
    ]
      .join(" ")
      .toLowerCase();

    return tokens.every((token) => haystack.includes(token));
  });
}

export type BookmarkShelfFilter = "all" | BookmarkShelf;

export interface BookmarkFilterOptions {
  readonly shelf: BookmarkShelfFilter;
  readonly keyword: string;
}

export function filterBookmarksByShelfAndKeyword(
  bookmarks: readonly EnrichedBookmark[],
  options: BookmarkFilterOptions,
): EnrichedBookmark[] {
  const shelfScoped =
    options.shelf === "all"
      ? bookmarks
      : bookmarks.filter(
          (bookmark) => normalizeBookmarkShelf(bookmark.shelf) === options.shelf,
        );
  return filterBookmarks(shelfScoped, options.keyword);
}

export function formatGrowthPercentage(
  growthPct: number | null | undefined,
): string {
  if (
    typeof growthPct !== "number" ||
    !Number.isFinite(growthPct) ||
    growthPct <= 0
  ) {
    return "";
  }
  if (growthPct < 0.1) {
    return "<0.1%";
  }
  if (growthPct < 9.95) {
    return `+${growthPct.toFixed(1)}%`;
  }
  return `+${Math.round(growthPct).toLocaleString("en-US")}%`;
}

export function summarizeBookmarkPortfolio(
  bookmarks: readonly EnrichedBookmark[],
): BookmarkPortfolioSummary {
  let rankedCount = 0;
  let totalWitnessedStarsDelta = 0;
  const shelfCounts: Record<BookmarkShelf, number> = {
    watch: 0,
    try: 0,
    "in-use": 0,
    study: 0,
  };

  for (const bookmark of bookmarks) {
    if (bookmark.isCurrentlyRanked) {
      rankedCount += 1;
    }
    totalWitnessedStarsDelta += normalizeNonNegativeMetric(
      bookmark.starsDeltaSinceBookmark,
    );
    const shelf = normalizeBookmarkShelf(bookmark.shelf);
    shelfCounts[shelf] += 1;
  }

  return {
    totalCount: bookmarks.length,
    rankedCount,
    totalWitnessedStarsDelta,
    shelfCounts,
  };
}
