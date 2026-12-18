import {
  COLLECTIONS,
  buildReadMarkerMap,
  repositoryDocId,
  sortReadMarkersNewestFirst,
  type ReadMarker,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";
import {
  fetchOrderedReaderDocs,
  upsertReaderDocBySlugKey,
  type StoredSlugDoc,
} from "./reader-store-utils";

export const MAX_HYDRATED_READ_MARKERS = 400;
const DELETE_BATCH_CONCURRENCY = 5;

interface StoredReadMarkerDoc extends ReadMarker, StoredSlugDoc {}

interface PendingReadMarkerOverlay {
  readonly marker: ReadMarker;
  readonly generation: number;
}

let hydratedMarkersByDocId = new Map<string, ReadMarker>();
const confirmedLocalMarkers = new Map<string, ReadMarker>();
const pendingOverlays = new Map<string, PendingReadMarkerOverlay>();
const inFlightWriteBySlugKey = new Map<string, Promise<unknown>>();
let hasHydrated = false;
let inFlightHydration: Promise<Map<string, ReadMarker>> | null = null;
let inFlightClear: Promise<void> | null = null;
let hydrationSequence = 0;
let writeSequence = 0;
let clearGeneration = 0;

function mergeNewestMarker(
  target: Map<string, ReadMarker>,
  docId: string,
  marker: ReadMarker,
): void {
  const existing = target.get(docId);
  if (!existing || marker.lastReadAt >= existing.lastReadAt) {
    target.set(docId, marker);
  }
}

function composeReadMarkers(): Map<string, ReadMarker> {
  const merged = new Map(hydratedMarkersByDocId);
  for (const [docId, marker] of confirmedLocalMarkers.entries()) {
    mergeNewestMarker(merged, docId, marker);
  }
  for (const [docId, overlay] of pendingOverlays.entries()) {
    mergeNewestMarker(merged, docId, overlay.marker);
  }
  return merged;
}

async function fetchReaderReadMarkers(): Promise<Map<string, ReadMarker>> {
  const docs = await fetchOrderedReaderDocs<StoredReadMarkerDoc>(
    COLLECTIONS.READER_READ_MARKERS,
    "lastReadAt",
    MAX_HYDRATED_READ_MARKERS,
  );
  const markers: ReadMarker[] = [];
  for (const doc of docs) {
    if (doc?.slug && doc?.lastReadAt) {
      markers.push({
        slug: doc.slug,
        lastReadAt: doc.lastReadAt,
      });
    }
  }
  return buildReadMarkerMap(markers);
}

export function isReadMarkersHydrated(): boolean {
  return hasHydrated && inFlightClear === null;
}

export async function ensureReadMarkersHydrated(
  forceRefresh = false,
): Promise<Map<string, ReadMarker>> {
  if (inFlightClear) {
    await inFlightClear.catch(() => undefined);
  }

  if (!forceRefresh && hasHydrated) {
    return composeReadMarkers();
  }

  if (!forceRefresh && inFlightHydration) {
    return inFlightHydration;
  }

  if (forceRefresh && inFlightWriteBySlugKey.size > 0) {
    await Promise.allSettled(Array.from(inFlightWriteBySlugKey.values()));
  }

  const requestId = ++hydrationSequence;
  const startWriteSequence = writeSequence;
  const request = fetchReaderReadMarkers()
    .then((remoteMap) => {
      if (requestId === hydrationSequence) {
        hydratedMarkersByDocId = remoteMap;
        if (forceRefresh && writeSequence === startWriteSequence) {
          confirmedLocalMarkers.clear();
        }
        hasHydrated = true;
      }
      return composeReadMarkers();
    })
    .finally(() => {
      if (inFlightHydration === request) {
        inFlightHydration = null;
      }
    });

  inFlightHydration = request;
  return request;
}

export function hydrateReadMarkersSilently(): void {
  void ensureReadMarkersHydrated().catch((error) => {
    console.warn("Silent read-marker hydration failed:", error);
  });
}

export function getCachedReadMarkers(): Map<string, ReadMarker> {
  return composeReadMarkers();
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

export async function markRepositoryAsRead(
  slug: RepositorySlug,
): Promise<ReadMarker> {
  const slugKey = repositoryDocId(slug);
  const lastReadAt = new Date().toISOString();
  const marker: ReadMarker = { slug, lastReadAt };
  const writeGeneration = clearGeneration;
  writeSequence++;

  pendingOverlays.set(slugKey, { marker, generation: writeGeneration });

  const activeClear = inFlightClear ?? Promise.resolve();
  const priorWrite = inFlightWriteBySlugKey.get(slugKey) ?? Promise.resolve();
  const writePromise = Promise.allSettled([activeClear, priorWrite])
    .then(async () => {
      if (writeGeneration < clearGeneration) {
        return marker;
      }

      await upsertReaderDocBySlugKey(
        COLLECTIONS.READER_READ_MARKERS,
        slugKey,
        { slugKey, slug, lastReadAt },
      );

      if (writeGeneration === clearGeneration) {
        mergeNewestMarker(confirmedLocalMarkers, slugKey, marker);
      }
      const currentOverlay = pendingOverlays.get(slugKey);
      if (
        currentOverlay?.marker.lastReadAt === lastReadAt &&
        currentOverlay.generation === writeGeneration
      ) {
        pendingOverlays.delete(slugKey);
      }
      return marker;
    })
    .catch((error) => {
      const currentOverlay = pendingOverlays.get(slugKey);
      if (
        currentOverlay?.marker.lastReadAt === lastReadAt &&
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

export async function clearAllReadMarkers(): Promise<void> {
  if (inFlightClear) {
    return inFlightClear;
  }

  const myClearGeneration = ++clearGeneration;
  hydrationSequence++;
  inFlightHydration = null;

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
    for (const [slugKey, overlay] of pendingOverlays.entries()) {
      if (overlay.generation < myClearGeneration) {
        pendingOverlays.delete(slugKey);
      }
    }
    hasHydrated = true;
    hydrationSequence++;
  })()
    .catch((error) => {
      if (removedAny) {
        hasHydrated = false;
        hydratedMarkersByDocId = new Map();
        confirmedLocalMarkers.clear();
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
