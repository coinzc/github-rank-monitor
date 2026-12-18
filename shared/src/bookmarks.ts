import {
  repositoryDocId,
  type Repository,
  type RepositorySlug,
} from "./index";

export interface Bookmark {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly description: string | null;
  readonly briefOneLine: string | null;
  readonly technologyTags: readonly string[];
  readonly bookmarkedAt: string;
}

export interface BookmarkViewItem extends Bookmark {
  readonly isCurrentlyRanked: boolean;
}

export function createBookmarkFromRepository(
  repository: Repository,
  bookmarkedAt: string,
): Bookmark {
  return {
    slug: repository.slug,
    owner: repository.owner,
    name: repository.name,
    primaryLanguage: repository.primaryLanguage,
    totalStars: repository.totalStars,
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

export function mergeBookmarksWithRepositories(
  bookmarks: readonly Bookmark[],
  repositoriesByDocId: ReadonlyMap<string, Repository>,
  latestCycleCapturedAt: string | null,
): BookmarkViewItem[] {
  const dedupedByDocId = new Map<string, Bookmark>();

  for (const bookmark of bookmarks) {
    const docId = repositoryDocId(bookmark.slug);
    const existing = dedupedByDocId.get(docId);
    if (!existing || bookmark.bookmarkedAt > existing.bookmarkedAt) {
      dedupedByDocId.set(docId, bookmark);
    }
  }

  const merged: BookmarkViewItem[] = [];
  for (const [docId, bookmark] of dedupedByDocId.entries()) {
    const repository = repositoriesByDocId.get(docId);
    merged.push({
      slug: repository?.slug ?? bookmark.slug,
      owner: repository?.owner ?? bookmark.owner,
      name: repository?.name ?? bookmark.name,
      primaryLanguage: repository
        ? repository.primaryLanguage
        : bookmark.primaryLanguage,
      totalStars: repository ? repository.totalStars : bookmark.totalStars,
      description: repository ? repository.description : bookmark.description,
      briefOneLine: repository
        ? (repository.brief?.oneLinePositioning ?? null)
        : bookmark.briefOneLine,
      technologyTags: repository
        ? (repository.brief?.technologyTags ?? [])
        : bookmark.technologyTags,
      bookmarkedAt: bookmark.bookmarkedAt,
      isCurrentlyRanked: isRepositoryCurrentlyRanked(
        repository?.latestRankedAt,
        latestCycleCapturedAt,
      ),
    });
  }

  return merged.sort((a, b) => {
    const timeOrder = b.bookmarkedAt.localeCompare(a.bookmarkedAt);
    if (timeOrder !== 0) {
      return timeOrder;
    }
    return a.slug.localeCompare(b.slug);
  });
}

export function filterBookmarks(
  bookmarks: readonly BookmarkViewItem[],
  keyword: string,
): BookmarkViewItem[] {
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
