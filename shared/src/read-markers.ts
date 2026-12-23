import {
  repositoryDocId,
  type RankEntry,
  type RepositorySlug,
} from "./index";

export const READ_MARKER_RESURFACE_DAYS = 7;
const READ_MARKER_RESURFACE_MS =
  READ_MARKER_RESURFACE_DAYS * 24 * 60 * 60 * 1000;

export interface ReadMarker {
  readonly slug: RepositorySlug;
  readonly lastReadAt: string;
}

export function buildReadMarkerMap(
  markers: readonly ReadMarker[],
): Map<string, ReadMarker> {
  const byDocId = new Map<string, ReadMarker>();
  for (const marker of markers) {
    const docId = repositoryDocId(marker.slug);
    const existing = byDocId.get(docId);
    if (!existing || marker.lastReadAt > existing.lastReadAt) {
      byDocId.set(docId, marker);
    }
  }
  return byDocId;
}

export function sortReadMarkersNewestFirst(
  markers: readonly ReadMarker[],
): ReadMarker[] {
  return [...markers].sort((left, right) => {
    if (left.lastReadAt !== right.lastReadAt) {
      return right.lastReadAt.localeCompare(left.lastReadAt);
    }
    return left.slug.localeCompare(right.slug);
  });
}

export function isRankEntryRead(
  entry: Pick<RankEntry, "slug" | "isNewEntry">,
  readMarkersByDocId: ReadonlyMap<string, ReadMarker>,
  referenceTime: Date,
): boolean {
  const marker = readMarkersByDocId.get(repositoryDocId(entry.slug));
  if (!marker) {
    return false;
  }

  const lastReadMs = Date.parse(marker.lastReadAt);
  if (Number.isNaN(lastReadMs)) {
    return false;
  }

  const elapsedMs = referenceTime.getTime() - lastReadMs;
  if (entry.isNewEntry === true && elapsedMs > READ_MARKER_RESURFACE_MS) {
    return false;
  }

  return true;
}
