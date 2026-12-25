import {
  COLLECTIONS,
  buildReadMarkerMap,
  createReadMarker,
  mergeReadMarkerPair,
  repositoryDocId,
  sortReadMarkersNewestFirst,
  type ReadMarker,
  type ReadMarkerMetadata,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";
import {
  fetchOrderedReaderDocs,
  removeReaderDocsBySlugKey,
  upsertReaderDocBySlugKey,
  type StoredSlugDoc,
} from "./reader-store-utils";
import { fetchRepositoriesBySlugs } from "./repository-service";

export const MAX_HYDRATED_READ_MARKERS = 400;
export const MAX_FULL_READ_MARKERS = 2000;
const DELETE_BATCH_CONCURRENCY = 5;

export interface BackfilledReadMarkerMeta {
  readonly primaryLanguage?: string;
  readonly summary?: string;
}

interface StoredReadMarkerDoc extends ReadMarker, StoredSlugDoc {}

interface PendingReadMarkerOverlay {
  readonly marker: ReadMarker | null;
  readonly generation: number;
  readonly sequence: number;
}

let hydratedMarkersByDocId = new Map<string, ReadMarker>();
const confirmedLocalMarkers = new Map<string, ReadMarker>();
const confirmedLocalDeletions = new Set<string>();
const pendingOverlays = new Map<string, PendingReadMarkerOverlay>();
const inFlightWriteBySlugKey = new Map<string, Promise<unknown>>();
let hasHydrated = false;
let hasHydratedFull = false;
let hasMoreRemote = false;
let inFlightHydration: Promise<Map<string, ReadMarker>> | null = null;
let inFlightHydrationCap = 0;
let inFlightClear: Promise<void> | null = null;
let hydrationSequence = 0;
let writeSequence = 0;
let clearGeneration = 0;

// Cross-page shared legacy metadata backfill cache
const backfilledMetaByDocId = new Map<string, BackfilledReadMarkerMeta>();
const attemptedBackfillDocIds = new Set<string>();
let backfillGeneration = 0;

function mergeNewestMarker(
  target: Map<string, ReadMarker>,
  docId: string,
  marker: ReadMarker,
): void {
  const existing = target.get(docId);
  if (!existing) {
    target.set(docId, createReadMarker(marker.slug, marker.lastReadAt, marker));
    return;
  }
  target.set(docId, mergeReadMarkerPair(existing, marker));
}

function composeReadMarkers(): Map<string, ReadMarker> {
  const merged = new Map(hydratedMarkersByDocId);
  for (const deletedDocId of confirmedLocalDeletions) {
    merged.delete(deletedDocId);
  }
  for (const [docId, marker] of confirmedLocalMarkers.entries()) {
    mergeNewestMarker(merged, docId, marker);
  }
  for (const [docId, overlay] of pendingOverlays.entries()) {
    if (overlay.marker === null) {
      merged.delete(docId);
    } else {
      mergeNewestMarker(merged, docId, overlay.marker);
    }
  }
  return merged;
}

async function fetchReaderReadMarkers(maxDocs: number): Promise<{
  readonly markersByDocId: Map<string, ReadMarker>;
  readonly hasMore: boolean;
}> {
  const docs = await fetchOrderedReaderDocs<StoredReadMarkerDoc>(
    COLLECTIONS.READER_READ_MARKERS,
    "lastReadAt",
    maxDocs + 1,
  );
  const hasMore = docs.length > maxDocs;
  const boundedDocs = hasMore ? docs.slice(0, maxDocs) : docs;
  const markers: ReadMarker[] = [];
  for (const doc of boundedDocs) {
    if (doc?.slug && doc?.lastReadAt) {
      markers.push(
        createReadMarker(doc.slug, doc.lastReadAt, {
          primaryLanguage: doc.primaryLanguage,
          summary: doc.summary,
        }),
      );
    }
  }
  return {
    markersByDocId: buildReadMarkerMap(markers),
    hasMore,
  };
}

export function isReadMarkersHydrated(): boolean {
  return hasHydrated && inFlightClear === null;
}

export function isAllReadMarkersHydrated(): boolean {
  return hasHydrated && (hasHydratedFull || !hasMoreRemote) && inFlightClear === null;
}

export function hasMoreRemoteReadMarkers(): boolean {
  return hasMoreRemote;
}

async function hydrateReadMarkersWithCap(
  maxDocs: number,
  forceRefresh: boolean,
): Promise<Map<string, ReadMarker>> {
  if (inFlightClear) {
    await inFlightClear.catch(() => undefined);
  }

  const satisfiesCap =
    maxDocs <= MAX_HYDRATED_READ_MARKERS || hasHydratedFull || !hasMoreRemote;
  if (!forceRefresh && hasHydrated && satisfiesCap) {
    return composeReadMarkers();
  }

  if (!forceRefresh && inFlightHydration && inFlightHydrationCap >= maxDocs) {
    return inFlightHydration;
  }

  if (forceRefresh && inFlightWriteBySlugKey.size > 0) {
    await Promise.allSettled(Array.from(inFlightWriteBySlugKey.values()));
  }

  const requestId = ++hydrationSequence;
  const startWriteSequence = writeSequence;
  const request = fetchReaderReadMarkers(maxDocs)
    .then(({ markersByDocId: remoteMap, hasMore }) => {
      if (requestId === hydrationSequence) {
        hydratedMarkersByDocId = remoteMap;
        hasMoreRemote = hasMore;
        hasHydrated = true;
        hasHydratedFull = maxDocs >= MAX_FULL_READ_MARKERS || !hasMore;
        if (forceRefresh && writeSequence === startWriteSequence) {
          confirmedLocalMarkers.clear();
          confirmedLocalDeletions.clear();
        }
      }
      return composeReadMarkers();
    })
    .finally(() => {
      if (inFlightHydration === request) {
        inFlightHydration = null;
        inFlightHydrationCap = 0;
      }
    });

  inFlightHydration = request;
  inFlightHydrationCap = maxDocs;
  return request;
}

export async function ensureReadMarkersHydrated(
  forceRefresh = false,
): Promise<Map<string, ReadMarker>> {
  return hydrateReadMarkersWithCap(MAX_HYDRATED_READ_MARKERS, forceRefresh);
}

export async function ensureAllReadMarkersHydrated(
  forceRefresh = false,
): Promise<Map<string, ReadMarker>> {
  return hydrateReadMarkersWithCap(MAX_FULL_READ_MARKERS, forceRefresh);
}

export function hydrateReadMarkersSilently(): void {
  void ensureReadMarkersHydrated().catch((error) => {
    console.warn("Silent read-marker hydration failed:", error);
  });
}

export function getCachedReadMarkers(): Map<string, ReadMarker> {
  return composeReadMarkers();
}

export function getCachedReadMarkerBySlug(
  slug: RepositorySlug,
): ReadMarker | null {
  return composeReadMarkers().get(repositoryDocId(slug)) ?? null;
}

export function listRecentReadMarkers(limit?: number): ReadMarker[] {
  const sorted = sortReadMarkersNewestFirst(
    Array.from(composeReadMarkers().values()),
  );
  if (limit !== undefined && limit >= 0) {
    return sorted.slice(0, limit);
  }
  return sorted;
}

export function getBackfilledReadMarkerMeta(
  slug: RepositorySlug,
): BackfilledReadMarkerMeta | undefined {
  return backfilledMetaByDocId.get(repositoryDocId(slug));
}

export function getBackfilledReadMarkerMetaMap(): ReadonlyMap<
  string,
  BackfilledReadMarkerMeta
> {
  return backfilledMetaByDocId;
}

export function invalidateReadMarkerMetadataBackfill(): void {
  backfillGeneration += 1;
  attemptedBackfillDocIds.clear();
}

export async function ensureReadMarkerMetadataBackfilled(
  markers: readonly ReadMarker[],
): Promise<boolean> {
  const missingSlugs: RepositorySlug[] = [];
  const requestedDocIds: string[] = [];

  for (const marker of markers) {
    const hasLanguage = Boolean(marker.primaryLanguage?.trim());
    const hasSummary = Boolean(marker.summary?.trim());
    if (hasLanguage && hasSummary) {
      continue;
    }
    const docId = repositoryDocId(marker.slug);
    if (attemptedBackfillDocIds.has(docId)) {
      continue;
    }
    attemptedBackfillDocIds.add(docId);
    requestedDocIds.push(docId);
    missingSlugs.push(marker.slug);
  }

  if (missingSlugs.length === 0) {
    return false;
  }

  const requestGeneration = backfillGeneration;
  try {
    const repositoriesByDocId = await fetchRepositoriesBySlugs(missingSlugs);
    if (requestGeneration !== backfillGeneration) {
      return false;
    }
    let updated = false;
    for (const [docId, repository] of repositoriesByDocId.entries()) {
      const primaryLanguage = repository.primaryLanguage?.trim() || undefined;
      // Fall back to repository.description when Chinese Brief is not yet generated
      const summary =
        repository.brief?.oneLinePositioning?.trim() ||
        repository.description?.trim() ||
        undefined;
      if (primaryLanguage || summary) {
        const previous = backfilledMetaByDocId.get(docId);
        if (
          previous?.primaryLanguage !== primaryLanguage ||
          previous?.summary !== summary
        ) {
          backfilledMetaByDocId.set(docId, {
            primaryLanguage,
            summary,
          });
          updated = true;
        }
      }
    }
    return updated;
  } catch (error) {
    console.warn("Failed to backfill read marker metadata:", error);
    if (requestGeneration === backfillGeneration) {
      for (const docId of requestedDocIds) {
        attemptedBackfillDocIds.delete(docId);
      }
    }
    return false;
  }
}

function writeReadMarker(
  slug: RepositorySlug,
  lastReadAt: string,
  metadata?: ReadMarkerMetadata,
): Promise<ReadMarker> {
  const slugKey = repositoryDocId(slug);
  const existing = composeReadMarkers().get(slugKey);
  const marker = createReadMarker(slug, lastReadAt, {
    primaryLanguage: metadata?.primaryLanguage ?? existing?.primaryLanguage,
    summary: metadata?.summary ?? existing?.summary,
  });
  const writeGeneration = clearGeneration;
  const seq = ++writeSequence;

  pendingOverlays.set(slugKey, {
    marker,
    generation: writeGeneration,
    sequence: seq,
  });

  const activeClear = inFlightClear ?? Promise.resolve();
  const priorWrite = inFlightWriteBySlugKey.get(slugKey) ?? Promise.resolve();
  const writePromise = Promise.allSettled([activeClear, priorWrite])
    .then(async () => {
      if (writeGeneration < clearGeneration) {
        const currentOverlay = pendingOverlays.get(slugKey);
        if (currentOverlay?.sequence === seq) {
          pendingOverlays.delete(slugKey);
        }
        return marker;
      }

      await upsertReaderDocBySlugKey(COLLECTIONS.READER_READ_MARKERS, slugKey, {
        slugKey,
        ...marker,
      });

      if (writeGeneration === clearGeneration) {
        confirmedLocalDeletions.delete(slugKey);
        mergeNewestMarker(confirmedLocalMarkers, slugKey, marker);
      }
      const currentOverlay = pendingOverlays.get(slugKey);
      if (currentOverlay?.sequence === seq) {
        pendingOverlays.delete(slugKey);
      }
      return marker;
    })
    .catch((error) => {
      const currentOverlay = pendingOverlays.get(slugKey);
      if (
        currentOverlay?.sequence === seq &&
        currentOverlay.generation === writeGeneration
      ) {
        pendingOverlays.delete(slugKey);
      }
      throw error;
    });

  inFlightWriteBySlugKey.set(slugKey, writePromise);
  writePromise
    .catch(() => undefined)
    .finally(() => {
      if (inFlightWriteBySlugKey.get(slugKey) === writePromise) {
        inFlightWriteBySlugKey.delete(slugKey);
      }
    });

  return writePromise;
}

export async function markRepositoryAsRead(
  slug: RepositorySlug,
  metadata?: ReadMarkerMetadata,
): Promise<ReadMarker> {
  return writeReadMarker(slug, new Date().toISOString(), metadata);
}

export async function restoreReadMarker(
  marker: ReadMarker,
): Promise<ReadMarker> {
  return writeReadMarker(marker.slug, marker.lastReadAt, {
    primaryLanguage: marker.primaryLanguage,
    summary: marker.summary,
  });
}

export async function unmarkRepositoryAsRead(
  slug: RepositorySlug,
): Promise<void> {
  const slugKey = repositoryDocId(slug);
  const writeGeneration = clearGeneration;
  const seq = ++writeSequence;

  pendingOverlays.set(slugKey, {
    marker: null,
    generation: writeGeneration,
    sequence: seq,
  });

  const activeClear = inFlightClear ?? Promise.resolve();
  const priorWrite = inFlightWriteBySlugKey.get(slugKey) ?? Promise.resolve();
  const deletePromise = Promise.allSettled([activeClear, priorWrite])
    .then(async () => {
      if (writeGeneration < clearGeneration) {
        const currentOverlay = pendingOverlays.get(slugKey);
        if (currentOverlay?.sequence === seq) {
          pendingOverlays.delete(slugKey);
        }
        return;
      }

      await removeReaderDocsBySlugKey(COLLECTIONS.READER_READ_MARKERS, slugKey);

      if (writeGeneration === clearGeneration) {
        hydratedMarkersByDocId.delete(slugKey);
        confirmedLocalMarkers.delete(slugKey);
        confirmedLocalDeletions.add(slugKey);
      }
      const currentOverlay = pendingOverlays.get(slugKey);
      if (currentOverlay?.sequence === seq) {
        pendingOverlays.delete(slugKey);
      }
    })
    .catch((error) => {
      const currentOverlay = pendingOverlays.get(slugKey);
      if (
        currentOverlay?.sequence === seq &&
        currentOverlay.generation === writeGeneration
      ) {
        pendingOverlays.delete(slugKey);
      }
      throw error;
    });

  inFlightWriteBySlugKey.set(slugKey, deletePromise);
  deletePromise
    .catch(() => undefined)
    .finally(() => {
      if (inFlightWriteBySlugKey.get(slugKey) === deletePromise) {
        inFlightWriteBySlugKey.delete(slugKey);
      }
    });

  return deletePromise;
}

export async function clearAllReadMarkers(): Promise<void> {
  if (inFlightClear) {
    return inFlightClear;
  }

  const myClearGeneration = ++clearGeneration;
  hydrationSequence++;
  inFlightHydration = null;
  inFlightHydrationCap = 0;

  let removedAny = false;
  const clearPromise = (async () => {
    await Promise.allSettled(Array.from(inFlightWriteBySlugKey.values()));

    const db = wx.cloud.database();
    const attemptedDocIds = new Set<string>();

    while (true) {
      const response = await db
        .collection(COLLECTIONS.READER_READ_MARKERS)
        .limit(CLOUDBASE_CLIENT_PAGE_LIMIT)
        .get();
      const batch = response.data as unknown as StoredReadMarkerDoc[];
      if (batch.length === 0) {
        break;
      }

      const docIds = batch
        .map((doc) => doc._id)
        .filter((id): id is string => typeof id === "string" && id.length > 0);
      if (docIds.length === 0) {
        throw new Error("Read marker documents are missing _id");
      }

      for (const docId of docIds) {
        if (attemptedDocIds.has(docId)) {
          throw new Error("Failed to make progress while clearing read markers");
        }
        attemptedDocIds.add(docId);
      }

      removedAny = true;
      for (
        let offset = 0;
        offset < docIds.length;
        offset += DELETE_BATCH_CONCURRENCY
      ) {
        const chunk = docIds.slice(offset, offset + DELETE_BATCH_CONCURRENCY);
        const results = await Promise.allSettled(
          chunk.map((docId) =>
            db.collection(COLLECTIONS.READER_READ_MARKERS).doc(docId).remove(),
          ),
        );
        const rejected = results.find(
          (result): result is PromiseRejectedResult =>
            result.status === "rejected",
        );
        if (rejected) {
          throw rejected.reason;
        }
      }
    }

    hydratedMarkersByDocId = new Map();
    confirmedLocalMarkers.clear();
    confirmedLocalDeletions.clear();
    backfillGeneration += 1;
    attemptedBackfillDocIds.clear();
    backfilledMetaByDocId.clear();
    for (const [slugKey, overlay] of pendingOverlays.entries()) {
      if (overlay.generation < myClearGeneration) {
        pendingOverlays.delete(slugKey);
      }
    }
    hasHydrated = true;
    hasHydratedFull = true;
    hasMoreRemote = false;
    hydrationSequence++;
  })()
    .catch((error) => {
      if (removedAny) {
        hasHydrated = false;
        hasHydratedFull = false;
        hasMoreRemote = false;
        hydratedMarkersByDocId = new Map();
        confirmedLocalMarkers.clear();
        confirmedLocalDeletions.clear();
        backfillGeneration += 1;
        attemptedBackfillDocIds.clear();
        backfilledMetaByDocId.clear();
        for (const [slugKey, overlay] of pendingOverlays.entries()) {
          if (overlay.generation < myClearGeneration) {
            pendingOverlays.delete(slugKey);
          }
        }
        hydrationSequence++;
      }
      throw error;
    })
    .finally(() => {
      if (inFlightClear === clearPromise) {
        inFlightClear = null;
      }
    });

  inFlightClear = clearPromise;
  return clearPromise;
}
