import {
  COLLECTIONS,
  DAILY_ALL_BOARD,
  createBookmarkFromRankEntry,
  createBookmarkFromRepository,
  isNonNegativeFiniteNumber,
  mergeBookmarksWithRepositories,
  normalizeBookmarkShelf,
  repositoryDocId,
  sortBookmarksNewestFirst,
  type Bookmark,
  type BookmarkShelf,
  type EnrichedBookmark,
  type RankEntry,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";
import { fetchBoardLatest } from "./board-service";
import {
  fetchOrderedReaderDocs,
  upsertReaderDocBySlugKey,
  type StoredSlugDoc,
} from "./reader-store-utils";
import { fetchRepositoriesBySlugs } from "./repository-service";

interface StoredBookmarkDoc extends Bookmark, StoredSlugDoc {}

let cachedBookmarks: Bookmark[] = [];
let hasHydrated = false;
let inFlightHydration: Promise<Bookmark[]> | null = null;
let hydrationSequence = 0;
let mutationSequence = 0;
const pendingOverlays = new Map<string, Bookmark | null>();
const activeMutationBySlug = new Map<string, number>();
const inFlightMutationCountBySlug = new Map<string, number>();
const inFlightShelfUpdateSlugs = new Set<string>();

function toPlainBookmark(doc: StoredBookmarkDoc): Bookmark {
  const totalStars = isNonNegativeFiniteNumber(doc.totalStars)
    ? doc.totalStars
    : 0;
  const hasInitialStars = isNonNegativeFiniteNumber(doc.initialStars);

  return {
    slug: doc.slug,
    owner: doc.owner,
    name: doc.name,
    primaryLanguage: doc.primaryLanguage ?? null,
    totalStars,
    ...(hasInitialStars ? { initialStars: doc.initialStars } : {}),
    shelf: normalizeBookmarkShelf(doc.shelf),
    description: doc.description ?? null,
    briefOneLine: doc.briefOneLine ?? null,
    technologyTags: Array.isArray(doc.technologyTags) ? doc.technologyTags : [],
    bookmarkedAt: doc.bookmarkedAt,
  };
}

function applyOverlays(baseBookmarks: readonly Bookmark[]): Bookmark[] {
  const byDocId = new Map<string, Bookmark>();
  for (const bookmark of baseBookmarks) {
    byDocId.set(repositoryDocId(bookmark.slug), bookmark);
  }
  for (const [docId, overlay] of pendingOverlays.entries()) {
    if (overlay === null) {
      byDocId.delete(docId);
    } else {
      byDocId.set(docId, overlay);
    }
  }
  return sortBookmarksNewestFirst([...byDocId.values()]);
}

async function fetchAllReaderBookmarks(): Promise<Bookmark[]> {
  const docs = await fetchOrderedReaderDocs<StoredBookmarkDoc>(
    COLLECTIONS.READER_BOOKMARKS,
    "bookmarkedAt",
  );
  const results: Bookmark[] = [];
  for (const doc of docs) {
    if (doc?.slug && doc?.bookmarkedAt) {
      results.push(toPlainBookmark(doc));
    }
  }
  return results;
}

async function hydrateBookmarks(force = false): Promise<Bookmark[]> {
  if (hasHydrated && !force) {
    return applyOverlays(cachedBookmarks);
  }

  if (inFlightHydration && !force) {
    return inFlightHydration;
  }

  const requestId = ++hydrationSequence;
  const request = fetchAllReaderBookmarks()
    .then((remoteBookmarks) => {
      if (requestId === hydrationSequence) {
        cachedBookmarks = applyOverlays(remoteBookmarks);
        for (const slugKey of Array.from(pendingOverlays.keys())) {
          if ((inFlightMutationCountBySlug.get(slugKey) ?? 0) === 0) {
            pendingOverlays.delete(slugKey);
          }
        }
        hasHydrated = true;
      }
      return applyOverlays(cachedBookmarks);
    })
    .finally(() => {
      if (inFlightHydration === request) {
        inFlightHydration = null;
      }
    });

  inFlightHydration = request;
  return request;
}

export function isBookmarksHydrated(): boolean {
  return hasHydrated;
}

export function ensureBookmarksHydrated(force = false): Promise<Bookmark[]> {
  return hydrateBookmarks(force);
}

export function hydrateBookmarksSilently(): void {
  void hydrateBookmarks(false).catch((error) => {
    console.warn("Silent bookmark hydration failed:", error);
  });
}

export function getBookmarkInCache(slug: RepositorySlug): Bookmark | null {
  const targetKey = repositoryDocId(slug);
  if (pendingOverlays.has(targetKey)) {
    return pendingOverlays.get(targetKey) ?? null;
  }
  return (
    cachedBookmarks.find(
      (bookmark) => repositoryDocId(bookmark.slug) === targetKey,
    ) ?? null
  );
}

export function isSlugBookmarkedInCache(slug: RepositorySlug): boolean {
  return getBookmarkInCache(slug) !== null;
}

export async function getRepositoryBookmark(
  slug: RepositorySlug,
): Promise<Bookmark | null> {
  if (hasHydrated) {
    return getBookmarkInCache(slug);
  }
  await hydrateBookmarks(false);
  return getBookmarkInCache(slug);
}

function beginSlugMutation(slugKey: string): number {
  const token = ++mutationSequence;
  activeMutationBySlug.set(slugKey, token);
  inFlightMutationCountBySlug.set(
    slugKey,
    (inFlightMutationCountBySlug.get(slugKey) ?? 0) + 1,
  );
  return token;
}

function endSlugMutation(slugKey: string): void {
  const nextCount = (inFlightMutationCountBySlug.get(slugKey) ?? 1) - 1;
  if (nextCount <= 0) {
    inFlightMutationCountBySlug.delete(slugKey);
  } else {
    inFlightMutationCountBySlug.set(slugKey, nextCount);
  }
}

function rollbackSlugOverlay(
  slugKey: string,
  hadPendingOverlay: boolean,
  previousOverlay: Bookmark | null | undefined,
  previousCached: Bookmark | null,
): void {
  if (hadPendingOverlay) {
    pendingOverlays.set(slugKey, previousOverlay ?? null);
  } else {
    pendingOverlays.delete(slugKey);
  }
  const withoutTarget = cachedBookmarks.filter(
    (bookmark) => repositoryDocId(bookmark.slug) !== slugKey,
  );
  cachedBookmarks = applyOverlays(
    previousCached ? [...withoutTarget, previousCached] : withoutTarget,
  );
}

async function persistNewBookmark(bookmark: Bookmark): Promise<Bookmark> {
  const slugKey = repositoryDocId(bookmark.slug);
  const mutationToken = beginSlugMutation(slugKey);
  const hadPendingOverlay = pendingOverlays.has(slugKey);
  const previousOverlay = pendingOverlays.get(slugKey);
  const previousCached =
    cachedBookmarks.find(
      (existing) => repositoryDocId(existing.slug) === slugKey,
    ) ?? null;

  pendingOverlays.set(slugKey, bookmark);
  cachedBookmarks = applyOverlays(cachedBookmarks);

  try {
    await upsertReaderDocBySlugKey(COLLECTIONS.READER_BOOKMARKS, slugKey, {
      slugKey,
      ...bookmark,
    });

    if (activeMutationBySlug.get(slugKey) === mutationToken) {
      pendingOverlays.set(slugKey, bookmark);
      cachedBookmarks = applyOverlays(cachedBookmarks);
    }
    return bookmark;
  } catch (error) {
    if (activeMutationBySlug.get(slugKey) === mutationToken) {
      rollbackSlugOverlay(
        slugKey,
        hadPendingOverlay,
        previousOverlay,
        previousCached,
      );
    }
    throw error;
  } finally {
    endSlugMutation(slugKey);
  }
}

export function addBookmark(repository: Repository): Promise<Bookmark> {
  const bookmark = createBookmarkFromRepository(
    repository,
    new Date().toISOString(),
  );
  return persistNewBookmark(bookmark);
}

export function addBookmarkFromRankEntry(entry: RankEntry): Promise<Bookmark> {
  const bookmark = createBookmarkFromRankEntry(entry, new Date().toISOString());
  return persistNewBookmark(bookmark);
}

export async function removeBookmark(slug: RepositorySlug): Promise<void> {
  const db = wx.cloud.database();
  const slugKey = repositoryDocId(slug);
  const mutationToken = beginSlugMutation(slugKey);
  const hadPendingOverlay = pendingOverlays.has(slugKey);
  const previousOverlay = pendingOverlays.get(slugKey);
  const previousCached =
    cachedBookmarks.find(
      (existing) => repositoryDocId(existing.slug) === slugKey,
    ) ?? null;

  pendingOverlays.set(slugKey, null);
  cachedBookmarks = applyOverlays(cachedBookmarks);

  try {
    const existing = await db
      .collection(COLLECTIONS.READER_BOOKMARKS)
      .where({ slugKey })
      .limit(CLOUDBASE_CLIENT_PAGE_LIMIT)
      .get();
    const docs = existing.data as unknown as StoredBookmarkDoc[];

    for (const doc of docs) {
      if (doc._id) {
        await db
          .collection(COLLECTIONS.READER_BOOKMARKS)
          .doc(doc._id)
          .remove();
      }
    }

    if (activeMutationBySlug.get(slugKey) === mutationToken) {
      pendingOverlays.set(slugKey, null);
      cachedBookmarks = applyOverlays(cachedBookmarks);
    }
  } catch (error) {
    if (activeMutationBySlug.get(slugKey) === mutationToken) {
      rollbackSlugOverlay(
        slugKey,
        hadPendingOverlay,
        previousOverlay,
        previousCached,
      );
    }
    throw error;
  } finally {
    endSlugMutation(slugKey);
  }
}

export async function updateBookmarkShelf(
  slug: RepositorySlug,
  shelf: BookmarkShelf,
): Promise<Bookmark> {
  const nextShelf = normalizeBookmarkShelf(shelf);
  const slugKey = repositoryDocId(slug);
  if (inFlightShelfUpdateSlugs.has(slugKey)) {
    throw new Error(`Shelf update already in flight for ${slug}`);
  }

  const mutationToken = beginSlugMutation(slugKey);
  inFlightShelfUpdateSlugs.add(slugKey);

  const hadPendingOverlay = pendingOverlays.has(slugKey);
  const previousOverlay = pendingOverlays.get(slugKey);
  const previousCached =
    cachedBookmarks.find(
      (bookmark) => repositoryDocId(bookmark.slug) === slugKey,
    ) ?? null;
  const previousBookmark = getBookmarkInCache(slug);

  if (previousBookmark) {
    const optimisticBookmark: Bookmark = {
      ...previousBookmark,
      shelf: nextShelf,
    };
    pendingOverlays.set(slugKey, optimisticBookmark);
    cachedBookmarks = applyOverlays(cachedBookmarks);
  }

  try {
    const db = wx.cloud.database();
    const existing = await db
      .collection(COLLECTIONS.READER_BOOKMARKS)
      .where({ slugKey })
      .limit(1)
      .get();
    const existingDoc = (existing.data as unknown as StoredBookmarkDoc[])[0];

    if (!existingDoc?._id) {
      throw new Error(`Bookmark document not found for ${slug}`);
    }

    await db
      .collection(COLLECTIONS.READER_BOOKMARKS)
      .doc(existingDoc._id)
      .update({
        data: { shelf: nextShelf },
      });

    const updatedBookmark: Bookmark = {
      ...(previousBookmark ?? toPlainBookmark(existingDoc)),
      shelf: nextShelf,
    };

    if (activeMutationBySlug.get(slugKey) === mutationToken) {
      pendingOverlays.set(slugKey, updatedBookmark);
      cachedBookmarks = applyOverlays(cachedBookmarks);
    }

    return updatedBookmark;
  } catch (error) {
    if (activeMutationBySlug.get(slugKey) === mutationToken) {
      rollbackSlugOverlay(
        slugKey,
        hadPendingOverlay,
        previousOverlay,
        previousCached,
      );
    }
    throw error;
  } finally {
    endSlugMutation(slugKey);
    inFlightShelfUpdateSlugs.delete(slugKey);
  }
}

export async function loadEnrichedBookmarks(
  forceRefresh = false,
): Promise<EnrichedBookmark[]> {
  const bookmarks = await hydrateBookmarks(forceRefresh);
  if (bookmarks.length === 0) {
    return [];
  }

  const [repositoriesByDocId, latestBoard] = await Promise.all([
    fetchRepositoriesBySlugs(bookmarks.map((entry) => entry.slug)).catch(
      (error) => {
        console.warn("Failed to refresh bookmarked repositories:", error);
        return new Map<string, Repository>();
      },
    ),
    fetchBoardLatest(DAILY_ALL_BOARD).catch(() => null),
  ]);

  // Re-apply latest local cache/overlays so concurrent shelf changes or removals
  // made while repository metadata was loading are never clobbered.
  const latestBookmarks = applyOverlays(cachedBookmarks);
  return mergeBookmarksWithRepositories(
    latestBookmarks,
    repositoriesByDocId,
    latestBoard?.capturedAt ?? null,
  );
}
