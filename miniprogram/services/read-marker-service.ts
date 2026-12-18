import {
  COLLECTIONS,
  buildReadMarkerMap,
  repositoryDocId,
  type ReadMarker,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import {
  fetchOrderedReaderDocs,
  upsertReaderDocBySlugKey,
  type StoredSlugDoc,
} from "./reader-store-utils";

const MAX_HYDRATED_READ_MARKERS = 400;

interface StoredReadMarkerDoc extends ReadMarker, StoredSlugDoc {}

let hydratedMarkersByDocId = new Map<string, ReadMarker>();
const confirmedLocalMarkers = new Map<string, ReadMarker>();
const pendingOverlays = new Map<string, ReadMarker>();
const inFlightWriteBySlugKey = new Map<string, Promise<unknown>>();
let hasHydrated = false;
let inFlightHydration: Promise<Map<string, ReadMarker>> | null = null;
let hydrationSequence = 0;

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
  for (const [docId, marker] of pendingOverlays.entries()) {
    mergeNewestMarker(merged, docId, marker);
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
  return hasHydrated;
}

export async function ensureReadMarkersHydrated(): Promise<
  Map<string, ReadMarker>
> {
  if (hasHydrated) {
    return composeReadMarkers();
  }

  if (inFlightHydration) {
    return inFlightHydration;
  }

  const requestId = ++hydrationSequence;
  const request = fetchReaderReadMarkers()
    .then((remoteMap) => {
      if (requestId === hydrationSequence) {
        hydratedMarkersByDocId = remoteMap;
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

export async function markRepositoryAsRead(
  slug: RepositorySlug,
): Promise<ReadMarker> {
  const slugKey = repositoryDocId(slug);
  const lastReadAt = new Date().toISOString();
  const marker: ReadMarker = { slug, lastReadAt };

  const previousOverlay = pendingOverlays.get(slugKey);
  pendingOverlays.set(slugKey, marker);

  const priorWrite = inFlightWriteBySlugKey.get(slugKey) ?? Promise.resolve();
  const writePromise = priorWrite
    .catch(() => undefined)
    .then(async () => {
      await upsertReaderDocBySlugKey(
        COLLECTIONS.READER_READ_MARKERS,
        slugKey,
        { slugKey, slug, lastReadAt },
      );

      mergeNewestMarker(confirmedLocalMarkers, slugKey, marker);
      if (pendingOverlays.get(slugKey)?.lastReadAt === lastReadAt) {
        pendingOverlays.delete(slugKey);
      }
      return marker;
    })
    .catch((error) => {
      if (pendingOverlays.get(slugKey)?.lastReadAt === lastReadAt) {
        if (previousOverlay) {
          pendingOverlays.set(slugKey, previousOverlay);
        } else {
          pendingOverlays.delete(slugKey);
        }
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
