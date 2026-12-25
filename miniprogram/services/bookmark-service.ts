import {
  COLLECTIONS,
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
import { fetchLatestCycleCapturedAt } from "./board-service";
import {
  fetchOrderedReaderDocs,
  removeReaderDocsBySlugKey,
  upsertReaderDocBySlugKey,
  type StoredSlugDoc,
} from "./reader-store-utils";
import { fetchRepositoriesBySlugs } from "./repository-service";

interface StoredBookmarkDoc extends Bookmark, StoredSlugDoc {}

interface PendingBookmarkOverlay {
  readonly value: Bookmark | null;
  readonly token: number;
}

interface OverlaySnapshot {
  readonly slugKey: string;
  readonly previousOverlay: PendingBookmarkOverlay | undefined;
}

let hydratedBookmarksByDocId = new Map<string, Bookmark>();
const confirmedLocalChanges = new Map<string, Bookmark | null>();
const pendingOverlays = new Map<string, PendingBookmarkOverlay>();
const activeMutationBySlug = new Map<string, number>();
const inFlightWriteBySlugKey = new Map<string, Promise<unknown>>();
const inFlightShelfUpdateSlugs = new Set<string>();
let hasHydrated = false;
let inFlightHydration: Promise<Bookmark[]> | null = null;
let hydrationSequence = 0;
let mutationSequence = 0;

export const DEFERRED_REMOVAL_DURATION_MS = 5000;

export interface DeferredBookmarkRemovalState {
  readonly entry: EnrichedBookmark;
  readonly docId: string;
}

interface InternalDeferredRemoval extends DeferredBookmarkRemovalState {
  readonly timer: ReturnType<typeof setTimeout>;
}

type DeferredRemovalListener = (event: {
  readonly kind: "staged" | "undone" | "committed" | "failed";
  readonly entry: EnrichedBookmark;
}) => void;

let activeDeferredRemoval: InternalDeferredRemoval | null = null;
const deferredRemovalListeners = new Set<DeferredRemovalListener>();

function notifyDeferredRemovalListeners(event: {
  readonly kind: "staged" | "undone" | "committed" | "failed";
  readonly entry: EnrichedBookmark;
}): void {
  for (const listener of [...deferredRemovalListeners]) {
    try {
      listener(event);
    } catch (error) {
      console.error("Deferred bookmark removal listener failed:", error);
    }
  }
}

export function getPendingDeferredBookmarkRemoval(): DeferredBookmarkRemovalState | null {
  if (!activeDeferredRemoval) {
    return null;
  }
  return {
    entry: activeDeferredRemoval.entry,
    docId: activeDeferredRemoval.docId,
  };
}

export function subscribeDeferredBookmarkRemoval(
  listener: DeferredRemovalListener,
): () => void {
  deferredRemovalListeners.add(listener);
  return () => {
    deferredRemovalListeners.delete(listener);
  };
}

export function flushDeferredBookmarkRemoval(): void {
  const pending = activeDeferredRemoval;
  if (!pending) {
    return;
  }
  clearTimeout(pending.timer);
  activeDeferredRemoval = null;

  void removeBookmark(pending.entry.slug)
    .then(() => {
      notifyDeferredRemovalListeners({
        kind: "committed",
        entry: pending.entry,
      });
    })
    .catch((error) => {
      console.error(
        "Failed to commit deferred bookmark removal:",
        pending.entry.slug,
        error,
      );
      notifyDeferredRemovalListeners({
        kind: "failed",
        entry: pending.entry,
      });
    });
}

export function stageDeferredBookmarkRemoval(entry: EnrichedBookmark): void {
  if (activeDeferredRemoval) {
    flushDeferredBookmarkRemoval();
  }
  const docId = repositoryDocId(entry.slug);
  const timer = setTimeout(() => {
    flushDeferredBookmarkRemoval();
  }, DEFERRED_REMOVAL_DURATION_MS);

  activeDeferredRemoval = { entry, docId, timer };
  notifyDeferredRemovalListeners({ kind: "staged", entry });
}

export function undoDeferredBookmarkRemoval(): EnrichedBookmark | null {
  const pending = activeDeferredRemoval;
  if (!pending) {
    return null;
  }
  clearTimeout(pending.timer);
  activeDeferredRemoval = null;
  notifyDeferredRemovalListeners({ kind: "undone", entry: pending.entry });
  return pending.entry;
}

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

function composeBookmarkMap(): Map<string, Bookmark> {
  const byDocId = new Map(hydratedBookmarksByDocId);
  for (const [docId, committed] of confirmedLocalChanges.entries()) {
    if (committed === null) {
      byDocId.delete(docId);
    } else {
      byDocId.set(docId, committed);
    }
  }
  for (const [docId, overlay] of pendingOverlays.entries()) {
    if (overlay.value === null) {
      byDocId.delete(docId);
    } else {
      byDocId.set(docId, overlay.value);
    }
  }
  return byDocId;
}

function composeBookmarkList(): Bookmark[] {
  return sortBookmarksNewestFirst(Array.from(composeBookmarkMap().values()));
}

async function fetchAllReaderBookmarks(): Promise<Map<string, Bookmark>> {
  const docs = await fetchOrderedReaderDocs<StoredBookmarkDoc>(
    COLLECTIONS.READER_BOOKMARKS,
    "bookmarkedAt",
  );
  const byDocId = new Map<string, Bookmark>();
  for (const doc of docs) {
    if (doc?.slug && doc?.bookmarkedAt) {
      const bookmark = toPlainBookmark(doc);
      const docId = repositoryDocId(bookmark.slug);
      const existing = byDocId.get(docId);
      if (!existing || bookmark.bookmarkedAt > existing.bookmarkedAt) {
        byDocId.set(docId, bookmark);
      }
    }
  }
  return byDocId;
}

async function hydrateBookmarks(force = false): Promise<Bookmark[]> {
  if (hasHydrated && !force) {
    return composeBookmarkList();
  }

  if (inFlightHydration && !force) {
    return inFlightHydration;
  }

  if (force && inFlightWriteBySlugKey.size > 0) {
    await Promise.allSettled(Array.from(inFlightWriteBySlugKey.values()));
  }

  const requestId = ++hydrationSequence;
  const startMutationSequence = mutationSequence;
  const request = fetchAllReaderBookmarks()
    .then((remoteMap) => {
      if (requestId === hydrationSequence) {
        hydratedBookmarksByDocId = remoteMap;
        if (force && mutationSequence === startMutationSequence) {
          confirmedLocalChanges.clear();
        }
        hasHydrated = true;
      }
      return composeBookmarkList();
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
    return pendingOverlays.get(targetKey)?.value ?? null;
  }
  if (confirmedLocalChanges.has(targetKey)) {
    return confirmedLocalChanges.get(targetKey) ?? null;
  }
  return hydratedBookmarksByDocId.get(targetKey) ?? null;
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

function captureOverlaySnapshot(slugKey: string): OverlaySnapshot {
  return {
    slugKey,
    previousOverlay: pendingOverlays.get(slugKey),
  };
}

function restoreOverlaySnapshot(snapshot: OverlaySnapshot): void {
  if (snapshot.previousOverlay) {
    pendingOverlays.set(snapshot.slugKey, snapshot.previousOverlay);
  } else {
    pendingOverlays.delete(snapshot.slugKey);
  }
}

function queueSerializedSlugMutation<T>(
  slugKey: string,
  operation: () => Promise<T>,
): Promise<T> {
  const priorWrite = inFlightWriteBySlugKey.get(slugKey) ?? Promise.resolve();
  const nextWrite = priorWrite
    .catch(() => undefined)
    .then(operation);

  inFlightWriteBySlugKey.set(slugKey, nextWrite);
  nextWrite
    .catch(() => undefined)
    .finally(() => {
      if (inFlightWriteBySlugKey.get(slugKey) === nextWrite) {
        inFlightWriteBySlugKey.delete(slugKey);
      }
    });

  return nextWrite;
}

function persistNewBookmark(bookmark: Bookmark): Promise<Bookmark> {
  const slugKey = repositoryDocId(bookmark.slug);
  const mutationToken = ++mutationSequence;
  activeMutationBySlug.set(slugKey, mutationToken);
  const snapshot = captureOverlaySnapshot(slugKey);

  pendingOverlays.set(slugKey, { value: bookmark, token: mutationToken });

  return queueSerializedSlugMutation(slugKey, async () => {
    try {
      await upsertReaderDocBySlugKey(COLLECTIONS.READER_BOOKMARKS, slugKey, {
        slugKey,
        ...bookmark,
      });

      confirmedLocalChanges.set(slugKey, bookmark);
      if (pendingOverlays.get(slugKey)?.token === mutationToken) {
        pendingOverlays.delete(slugKey);
      }
      return bookmark;
    } catch (error) {
      if (activeMutationBySlug.get(slugKey) === mutationToken) {
        restoreOverlaySnapshot(snapshot);
      }
      throw error;
    }
  });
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

export function removeBookmark(slug: RepositorySlug): Promise<void> {
  const slugKey = repositoryDocId(slug);
  const mutationToken = ++mutationSequence;
  activeMutationBySlug.set(slugKey, mutationToken);
  const snapshot = captureOverlaySnapshot(slugKey);

  pendingOverlays.set(slugKey, { value: null, token: mutationToken });

  return queueSerializedSlugMutation(slugKey, async () => {
    try {
      await removeReaderDocsBySlugKey(COLLECTIONS.READER_BOOKMARKS, slugKey);

      hydratedBookmarksByDocId.delete(slugKey);
      confirmedLocalChanges.set(slugKey, null);
      if (pendingOverlays.get(slugKey)?.token === mutationToken) {
        pendingOverlays.delete(slugKey);
      }
    } catch (error) {
      if (activeMutationBySlug.get(slugKey) === mutationToken) {
        restoreOverlaySnapshot(snapshot);
      }
      throw error;
    }
  });
}

export function updateBookmarkShelf(
  slug: RepositorySlug,
  shelf: BookmarkShelf,
): Promise<Bookmark> {
  const nextShelf = normalizeBookmarkShelf(shelf);
  const slugKey = repositoryDocId(slug);
  if (inFlightShelfUpdateSlugs.has(slugKey)) {
    return Promise.reject(new Error(`Shelf update already in flight for ${slug}`));
  }

  const mutationToken = ++mutationSequence;
  activeMutationBySlug.set(slugKey, mutationToken);
  inFlightShelfUpdateSlugs.add(slugKey);

  const snapshot = captureOverlaySnapshot(slugKey);
  const previousBookmark = getBookmarkInCache(slug);

  if (previousBookmark) {
    pendingOverlays.set(slugKey, {
      value: {
        ...previousBookmark,
        shelf: nextShelf,
      },
      token: mutationToken,
    });
  }

  return queueSerializedSlugMutation(slugKey, async () => {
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

      confirmedLocalChanges.set(slugKey, updatedBookmark);
      if (pendingOverlays.get(slugKey)?.token === mutationToken) {
        pendingOverlays.delete(slugKey);
      }

      return updatedBookmark;
    } catch (error) {
      if (activeMutationBySlug.get(slugKey) === mutationToken) {
        restoreOverlaySnapshot(snapshot);
      }
      throw error;
    } finally {
      inFlightShelfUpdateSlugs.delete(slugKey);
    }
  });
}

export async function loadEnrichedBookmarks(
  forceRefresh = false,
): Promise<EnrichedBookmark[]> {
  const bookmarks = await hydrateBookmarks(forceRefresh);
  if (bookmarks.length === 0) {
    return [];
  }

  const [repositoriesByDocId, latestCycleCapturedAt] = await Promise.all([
    fetchRepositoriesBySlugs(bookmarks.map((entry) => entry.slug)).catch(
      (error) => {
        console.warn("Failed to refresh bookmarked repositories:", error);
        return new Map<string, Repository>();
      },
    ),
    fetchLatestCycleCapturedAt(forceRefresh).catch(() => null),
  ]);

  // Re-compose latest local cache/overlays so concurrent shelf changes or removals
  // made while repository metadata was loading are never clobbered.
  const latestBookmarks = composeBookmarkList();
  return mergeBookmarksWithRepositories(
    latestBookmarks,
    repositoriesByDocId,
    latestCycleCapturedAt,
  );
}
