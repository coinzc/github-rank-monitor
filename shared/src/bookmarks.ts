import { normalizeNonNegativeMetric } from "./board-projection";
import {
  repositoryDocId,
  type Repository,
  type RepositorySlug,
} from "./index";
import { normalizeIsoTimestamp } from "./repository-lifecycle";

export interface Bookmark {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly initialStars?: number;
  readonly description: string | null;
  readonly briefOneLine: string | null;
  readonly technologyTags: readonly string[];
  readonly bookmarkedAt: string;
}

export interface EnrichedBookmark extends Bookmark {
  readonly isCurrentlyRanked: boolean;
  readonly initialStars: number;
  readonly starsDeltaSinceBookmark: number;
  readonly starsGrowthPct: number | null;
  readonly latestRankedAt: string | null;
}

export interface BookmarkPortfolioSummary {
  readonly totalCount: number;
  readonly rankedCount: number;
  readonly totalWitnessedStarsDelta: number;
}

function resolveBookmarkInitialStars(
  bookmark: Pick<Bookmark, "initialStars" | "totalStars">,
): number {
  if (
    typeof bookmark.initialStars === "number" &&
    Number.isFinite(bookmark.initialStars) &&
    bookmark.initialStars >= 0
  ) {
    return bookmark.initialStars;
  }
  return normalizeNonNegativeMetric(bookmark.totalStars);
}

export function createBookmarkFromRepository(
  repository: Repository,
  bookmarkedAt: string,
): Bookmark {
  const safeTotalStars = normalizeNonNegativeMetric(repository.totalStars);
  return {
    slug: repository.slug,
    owner: repository.owner,
    name: repository.name,
    primaryLanguage: repository.primaryLanguage,
    totalStars: safeTotalStars,
    initialStars: safeTotalStars,
    description: repository.description,
    briefOneLine: repository.brief?.oneLinePositioning ?? null,
    technologyTags: repository.brief?.technologyTags ?? [],
    bookmarkedAt,
  };
}

export function isRepositoryCurrentlyRanked(
  latestRankedAt: string | undefined,
  latestCycleCapturedAt: string | null,
): boolean {
  if (!latestRankedAt || !latestCycleCapturedAt) {
    return false;
  }
  const rankedMs = Date.parse(latestRankedAt);
  const cycleMs = Date.parse(latestCycleCapturedAt);
  if (Number.isNaN(rankedMs) || Number.isNaN(cycleMs)) {
    return false;
  }
  return rankedMs >= cycleMs;
}

export function sortBookmarksNewestFirst<T extends Pick<Bookmark, "slug" | "bookmarkedAt">>(
  bookmarks: readonly T[],
): T[] {
  return [...bookmarks].sort((a, b) => {
    const timeOrder = b.bookmarkedAt.localeCompare(a.bookmarkedAt);
    if (timeOrder !== 0) {
      return timeOrder;
    }
    return a.slug.localeCompare(b.slug);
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
    const base = repository
      ? createBookmarkFromRepository(repository, bookmark.bookmarkedAt)
      : bookmark;

    merged.push({
      ...base,
      totalStars: latestStars,
      initialStars: baselineStars,
      isCurrentlyRanked: isRepositoryCurrentlyRanked(
        repository?.latestRankedAt,
        latestCycleCapturedAt,
      ),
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

export function formatBookmarkGrowthPct(
  starsGrowthPct: number | null,
): string {
  if (
    starsGrowthPct === null ||
    !Number.isFinite(starsGrowthPct) ||
    starsGrowthPct <= 0
  ) {
    return "";
  }
  if (starsGrowthPct < 0.1) {
    return "<0.1%";
  }
  if (starsGrowthPct < 9.95) {
    return `+${starsGrowthPct.toFixed(1)}%`;
  }
  return `+${Math.round(starsGrowthPct).toLocaleString("en-US")}%`;
}

export function summarizeBookmarkPortfolio(
  bookmarks: readonly EnrichedBookmark[],
): BookmarkPortfolioSummary {
  let rankedCount = 0;
  let totalWitnessedStarsDelta = 0;

  for (const bookmark of bookmarks) {
    if (bookmark.isCurrentlyRanked) {
      rankedCount += 1;
    }
    totalWitnessedStarsDelta += normalizeNonNegativeMetric(
      bookmark.starsDeltaSinceBookmark,
    );
  }

  return {
    totalCount: bookmarks.length,
    rankedCount,
    totalWitnessedStarsDelta,
  };
}
