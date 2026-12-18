import {
  COLLECTIONS,
  DAILY_ALL_BOARD,
  createBookmarkFromRepository,
  mergeBookmarksWithRepositories,
  repositoryDocId,
  sortBookmarksNewestFirst,
  type Bookmark,
  type EnrichedBookmark,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";
import { fetchBoardLatest } from "./board-service";
import { fetchRepositoriesBySlugs } from "./repository-service";

interface StoredBookmarkDoc extends Bookmark {
  readonly _id?: string;
  readonly slugKey?: string;
}

let cachedBookmarks: Bookmark[] = [];
let hasHydrated = false;
let inFlightHydration: Promise<Bookmark[]> | null = null;
let hydrationSequence = 0;
const pendingOverlays = new Map<string, Bookmark | null>();

function toPlainBookmark(doc: StoredBookmarkDoc): Bookmark {
  return {
    slug: doc.slug,
    owner: doc.owner,
    name: doc.name,
    primaryLanguage: doc.primaryLanguage ?? null,
    totalStars: typeof doc.totalStars === "number" ? doc.totalStars : 0,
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
  const db = wx.cloud.database();
  const results: Bookmark[] = [];
  let offset = 0;

  while (true) {
    const response = await db
      .collection(COLLECTIONS.READER_BOOKMARKS)
      .orderBy("bookmarkedAt", "desc")
      .skip(offset)
      .limit(CLOUDBASE_CLIENT_PAGE_LIMIT)
      .get();

    const batch = response.data as unknown as StoredBookmarkDoc[];
    for (const doc of batch) {
      if (doc?.slug && doc?.bookmarkedAt) {
        results.push(toPlainBookmark(doc));
      }
    }

    if (batch.length < CLOUDBASE_CLIENT_PAGE_LIMIT) {
      break;
    }
    offset += CLOUDBASE_CLIENT_PAGE_LIMIT;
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
        pendingOverlays.clear();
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

export function hydrateBookmarksSilently(): void {
  void hydrateBookmarks(false).catch((error) => {
    console.warn("Silent bookmark hydration failed:", error);
  });
}

export function isBookmarkedInCache(slug: RepositorySlug): boolean {
  const targetKey = repositoryDocId(slug);
  if (pendingOverlays.has(targetKey)) {
    return pendingOverlays.get(targetKey) !== null;
  }
  return cachedBookmarks.some(
    (bookmark) => repositoryDocId(bookmark.slug) === targetKey,
  );
}

export async function isRepositoryBookmarked(
  slug: RepositorySlug,
): Promise<boolean> {
  if (hasHydrated) {
    return isBookmarkedInCache(slug);
  }
  await hydrateBookmarks(false);
  return isBookmarkedInCache(slug);
}

export async function addBookmark(repository: Repository): Promise<Bookmark> {
  const db = wx.cloud.database();
  const slugKey = repositoryDocId(repository.slug);
  const bookmark = createBookmarkFromRepository(
    repository,
    new Date().toISOString(),
  );
  const record = { slugKey, ...bookmark };

  const existing = await db
    .collection(COLLECTIONS.READER_BOOKMARKS)
    .where({ slugKey })
    .limit(1)
    .get();
  const existingDoc = (existing.data as unknown as StoredBookmarkDoc[])[0];

  if (existingDoc?._id) {
    await db
      .collection(COLLECTIONS.READER_BOOKMARKS)
      .doc(existingDoc._id)
      .update({ data: record });
  } else {
    await db
      .collection(COLLECTIONS.READER_BOOKMARKS)
      .add({ data: record });
  }

  pendingOverlays.set(slugKey, bookmark);
  cachedBookmarks = applyOverlays(cachedBookmarks);
  return bookmark;
}

export async function removeBookmark(slug: RepositorySlug): Promise<void> {
  const db = wx.cloud.database();
  const slugKey = repositoryDocId(slug);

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

  pendingOverlays.set(slugKey, null);
  cachedBookmarks = applyOverlays(cachedBookmarks);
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

  return mergeBookmarksWithRepositories(
    bookmarks,
    repositoriesByDocId,
    latestBoard?.capturedAt ?? null,
  );
}
