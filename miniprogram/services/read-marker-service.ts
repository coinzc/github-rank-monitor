import {
  COLLECTIONS,
  buildReadMarkerMap,
  repositoryDocId,
  type ReadMarker,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";

interface StoredReadMarkerDoc extends ReadMarker {
  readonly _id?: string;
  readonly slugKey?: string;
}

let cachedMarkersByDocId = new Map<string, ReadMarker>();
let hasHydrated = false;
let inFlightHydration: Promise<Map<string, ReadMarker>> | null = null;
let hydrationSequence = 0;
const pendingOverlays = new Map<string, ReadMarker>();

function applyOverlays(
  base: ReadonlyMap<string, ReadMarker>,
): Map<string, ReadMarker> {
  const merged = new Map(base);
  for (const [docId, marker] of pendingOverlays.entries()) {
    const existing = merged.get(docId);
    if (!existing || marker.lastReadAt >= existing.lastReadAt) {
      merged.set(docId, marker);
    }
  }
  return merged;
}

async function fetchAllReaderReadMarkers(): Promise<Map<string, ReadMarker>> {
  const db = wx.cloud.database();
  const markers: ReadMarker[] = [];
  let offset = 0;

  while (true) {
    const response = await db
      .collection(COLLECTIONS.READER_READ_MARKERS)
      .orderBy("lastReadAt", "desc")
      .skip(offset)
      .limit(CLOUDBASE_CLIENT_PAGE_LIMIT)
      .get();

    const batch = response.data as unknown as StoredReadMarkerDoc[];
    for (const doc of batch) {
      if (doc?.slug && doc?.lastReadAt) {
        markers.push({
          slug: doc.slug,
          lastReadAt: doc.lastReadAt,
        });
      }
    }

    if (batch.length < CLOUDBASE_CLIENT_PAGE_LIMIT) {
      break;
    }
    offset += CLOUDBASE_CLIENT_PAGE_LIMIT;
  }

  return buildReadMarkerMap(markers);
}

export async function ensureReadMarkersHydrated(
  force = false,
): Promise<Map<string, ReadMarker>> {
  if (hasHydrated && !force) {
    return applyOverlays(cachedMarkersByDocId);
  }

  if (inFlightHydration && !force) {
    return inFlightHydration;
  }

  const requestId = ++hydrationSequence;
  const request = fetchAllReaderReadMarkers()
    .then((remoteMap) => {
      if (requestId === hydrationSequence) {
        cachedMarkersByDocId = applyOverlays(remoteMap);
        for (const [docId, overlay] of pendingOverlays.entries()) {
          const synced = remoteMap.get(docId);
          if (synced && synced.lastReadAt >= overlay.lastReadAt) {
            pendingOverlays.delete(docId);
          }
        }
        hasHydrated = true;
      }
      return applyOverlays(cachedMarkersByDocId);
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
  void ensureReadMarkersHydrated(false).catch((error) => {
    console.warn("Silent read-marker hydration failed:", error);
  });
}

export function getReadMarkersSnapshot(): Map<string, ReadMarker> {
  return applyOverlays(cachedMarkersByDocId);
}

export async function markRepositoryAsRead(
  slug: RepositorySlug,
): Promise<ReadMarker> {
  const slugKey = repositoryDocId(slug);
  const lastReadAt = new Date().toISOString();
  const marker: ReadMarker = { slug, lastReadAt };

  const previousOverlay = pendingOverlays.get(slugKey);
  pendingOverlays.set(slugKey, marker);

  try {
    const db = wx.cloud.database();
    const record = { slugKey, slug, lastReadAt };
    const existing = await db
      .collection(COLLECTIONS.READER_READ_MARKERS)
      .where({ slugKey })
      .limit(1)
      .get();
    const existingDoc = (existing.data as unknown as StoredReadMarkerDoc[])[0];

    if (existingDoc?._id) {
      await db
        .collection(COLLECTIONS.READER_READ_MARKERS)
        .doc(existingDoc._id)
        .update({ data: record });
    } else {
      await db
        .collection(COLLECTIONS.READER_READ_MARKERS)
        .add({ data: record });
    }

    cachedMarkersByDocId.set(slugKey, marker);
    if (pendingOverlays.get(slugKey)?.lastReadAt === lastReadAt) {
      pendingOverlays.delete(slugKey);
    }
    return marker;
  } catch (error) {
    if (pendingOverlays.get(slugKey)?.lastReadAt === lastReadAt) {
      if (previousOverlay) {
        pendingOverlays.set(slugKey, previousOverlay);
      } else {
        pendingOverlays.delete(slugKey);
      }
    }
    throw error;
  }
}
