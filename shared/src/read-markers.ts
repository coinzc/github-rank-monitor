import {
  repositoryDocId,
  type RankEntry,
  type RepositorySlug,
} from "./index";
import { diffUtc8DateKeys, toUtc8DateKey } from "./utc8-calendar";

export const READ_MARKER_RESURFACE_DAYS = 7;
export const ME_RECENT_READ_PREVIEW_LIMIT = 5;
export const READ_HISTORY_PAGE_STEP = 30;
const READ_MARKER_RESURFACE_MS =
  READ_MARKER_RESURFACE_DAYS * 24 * 60 * 60 * 1000;

export type ReadHistoryTimeBucket =
  | "today"
  | "yesterday"
  | "within7Days"
  | "olderThan7Days";

export interface ReadHistoryTimeBucketDefinition {
  readonly bucket: ReadHistoryTimeBucket;
  readonly label: string;
  readonly hint?: string;
}

export const READ_HISTORY_TIME_BUCKET_DEFINITIONS: readonly ReadHistoryTimeBucketDefinition[] =
  [
    { bucket: "today", label: "今天" },
    { bucket: "yesterday", label: "昨天" },
    { bucket: "within7Days", label: "近 7 天", hint: "在榜保持已读" },
    {
      bucket: "olderThan7Days",
      label: "7 天前",
      hint: "新上榜将自动恢复未读",
    },
  ];

export interface ReadMarkerMetadata {
  readonly primaryLanguage?: string | null;
  readonly summary?: string | null;
}

export interface ReadMarker extends ReadMarkerMetadata {
  readonly slug: RepositorySlug;
  readonly lastReadAt: string;
}

export interface ReadMarkerFilterableItem {
  readonly slug: RepositorySlug;
  readonly primaryLanguage?: string | null;
  readonly summary?: string | null;
}

export interface ReadMarkerFilterOptions {
  readonly keyword?: string;
  readonly primaryLanguage?: string | null;
}

export interface ReadMarkerLanguageFacet {
  readonly language: string;
  readonly count: number;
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

export function classifyReadMarkerTimeBucket(
  lastReadAt: string,
  referenceTime: Date,
): ReadHistoryTimeBucket {
  const lastReadMs = Date.parse(lastReadAt);
  if (Number.isNaN(lastReadMs)) {
    return "olderThan7Days";
  }

  const todayDateKey = toUtc8DateKey(referenceTime);
  const markerDateKey = toUtc8DateKey(new Date(lastReadMs));
  const diffDays = diffUtc8DateKeys(markerDateKey, todayDateKey);

  if (diffDays <= 0) {
    return "today";
  }
  if (diffDays === 1) {
    return "yesterday";
  }

  const elapsedMs = referenceTime.getTime() - lastReadMs;
  if (elapsedMs <= READ_MARKER_RESURFACE_MS) {
    return "within7Days";
  }

  return "olderThan7Days";
}

export function filterReadMarkerItems<T extends ReadMarkerFilterableItem>(
  items: readonly T[],
  options: ReadMarkerFilterOptions,
): T[] {
  const rawLanguage = options.primaryLanguage?.trim() ?? "";
  const languageLower =
    rawLanguage.length > 0 && rawLanguage.toLowerCase() !== "all"
      ? rawLanguage.toLowerCase()
      : "";
  const tokens = (options.keyword ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  if (!languageLower && tokens.length === 0) {
    return [...items];
  }

  return items.filter((item) => {
    if (languageLower) {
      const itemLang = item.primaryLanguage?.trim().toLowerCase() ?? "";
      if (itemLang !== languageLower) {
        return false;
      }
    }
    if (tokens.length > 0) {
      const haystack =
        `${item.slug} ${item.primaryLanguage ?? ""} ${item.summary ?? ""}`.toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) {
        return false;
      }
    }
    return true;
  });
}

export function collectReadMarkerLanguages(
  items: readonly Pick<ReadMarkerFilterableItem, "primaryLanguage">[],
): ReadMarkerLanguageFacet[] {
  const countsByKey = new Map<string, { label: string; count: number }>();

  for (const item of items) {
    const trimmed = item.primaryLanguage?.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    const existing = countsByKey.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      countsByKey.set(key, { label: trimmed, count: 1 });
    }
  }

  return Array.from(countsByKey.values())
    .map((entry) => ({
      language: entry.label,
      count: entry.count,
    }))
    .sort((left, right) => {
      if (left.count !== right.count) {
        return right.count - left.count;
      }
      return left.language.localeCompare(right.language);
    });
}
