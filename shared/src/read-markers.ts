import {
  repositoryDocId,
  type RankEntry,
  type RepositorySlug,
} from "./index";

export const READ_MARKER_RESURFACE_DAYS = 7;
const READ_MARKER_RESURFACE_MS =
  READ_MARKER_RESURFACE_DAYS * 24 * 60 * 60 * 1000;

export interface ReadMarkerMetadata {
  readonly primaryLanguage?: string | null;
  readonly summary?: string | null;
}

export interface ReadMarker extends ReadMarkerMetadata {
  readonly slug: RepositorySlug;
  readonly lastReadAt: string;
}

function normalizeOptionalMetadataText(
  value: string | null | undefined,
): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function createReadMarker(
  slug: RepositorySlug,
  lastReadAt: string,
  metadata?: ReadMarkerMetadata,
): ReadMarker {
  const primaryLanguage = normalizeOptionalMetadataText(
    metadata?.primaryLanguage,
  );
  const summary = normalizeOptionalMetadataText(metadata?.summary);
  return {
    slug,
    lastReadAt,
    ...(primaryLanguage !== undefined ? { primaryLanguage } : {}),
    ...(summary !== undefined ? { summary } : {}),
  };
}

export function mergeReadMarkerPair(
  existing: ReadMarker,
  incoming: ReadMarker,
): ReadMarker {
  const newer = incoming.lastReadAt > existing.lastReadAt ? incoming : existing;
  const older = newer === incoming ? existing : incoming;
  return createReadMarker(newer.slug, newer.lastReadAt, {
    primaryLanguage:
      normalizeOptionalMetadataText(newer.primaryLanguage) ??
      normalizeOptionalMetadataText(older.primaryLanguage),
    summary:
      normalizeOptionalMetadataText(newer.summary) ??
      normalizeOptionalMetadataText(older.summary),
  });
}

export function buildReadMarkerMap(
  markers: readonly ReadMarker[],
): Map<string, ReadMarker> {
  const byDocId = new Map<string, ReadMarker>();
  for (const marker of markers) {
    const docId = repositoryDocId(marker.slug);
    const existing = byDocId.get(docId);
    if (!existing) {
      byDocId.set(docId, createReadMarker(marker.slug, marker.lastReadAt, marker));
    } else {
      byDocId.set(docId, mergeReadMarkerPair(existing, marker));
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
