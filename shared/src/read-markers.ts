import { sortProjectedRankEntries, type BoardSortMode } from "./board-sort";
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

export interface BoardViewOptions {
  readonly newOnly: boolean;
  readonly hideRead: boolean;
  readonly sortMode?: BoardSortMode;
  readonly readMarkersByDocId: ReadonlyMap<string, ReadMarker>;
  readonly referenceTime: Date;
}

export interface ProjectedRankEntry {
  readonly entry: RankEntry;
  readonly isRead: boolean;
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

export function projectBoardRankEntries(
  entries: readonly RankEntry[],
  options: BoardViewOptions,
): ProjectedRankEntry[] {
  const projected: ProjectedRankEntry[] = [];

  for (const entry of entries) {
    if (options.newOnly && entry.isNewEntry !== true) {
      continue;
    }

    const isRead = isRankEntryRead(
      entry,
      options.readMarkersByDocId,
      options.referenceTime,
    );
    if (options.hideRead && isRead) {
      continue;
    }

    projected.push({ entry, isRead });
  }

  return sortProjectedRankEntries(projected, options.sortMode ?? "official");
}
