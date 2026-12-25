import {
  READ_HISTORY_TIME_BUCKET_DEFINITIONS,
  buildHighlightedSlugSegments,
  buildHighlightedTextSegments,
  classifyReadMarkerTimeBucket,
  repositoryDocId,
  type HighlightedTextSegment,
  type ReadHistoryTimeBucket,
  type ReadMarker,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { formatUtc8DateTime } from "./format";
import { getLanguageColor } from "./language-colors";

export interface ReadMarkerMetaLike {
  readonly primaryLanguage?: string;
  readonly summary?: string;
}

export interface DisplayReadTextSegment extends HighlightedTextSegment {
  readonly key: number;
}

export interface DisplayReadMarker {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly ownerSegments: readonly DisplayReadTextSegment[];
  readonly nameSegments: readonly DisplayReadTextSegment[];
  readonly primaryLanguage: string;
  readonly languageColor: string;
  readonly summary: string;
  readonly summarySegments: readonly DisplayReadTextSegment[];
  readonly lastReadAt: string;
  readonly lastReadAtLabel: string;
}

export interface ReadCountSummary {
  readonly countText: string;
  readonly shortMetric: string;
  readonly cardSubtitle: string;
  readonly viewAllLabel: string;
}

export interface DisplayReadHistoryGroup {
  readonly bucket: ReadHistoryTimeBucket;
  readonly label: string;
  readonly hint: string;
  readonly count: number;
  readonly items: readonly DisplayReadMarker[];
}

function toDisplaySegments(
  segments: readonly HighlightedTextSegment[],
): DisplayReadTextSegment[] {
  return segments.map((segment, index) => ({
    key: index,
    text: segment.text,
    matched: segment.matched,
  }));
}

export function formatReadCountSummary(
  totalReadCount: number,
  hasMoreRemote: boolean,
): ReadCountSummary {
  const safeCount =
    Number.isFinite(totalReadCount) && totalReadCount > 0
      ? Math.floor(totalReadCount)
      : 0;
  const countText = hasMoreRemote ? `${safeCount}+` : String(safeCount);

  return {
    countText,
    shortMetric: `${countText} 条已读`,
    cardSubtitle: hasMoreRemote
      ? `最近 ${countText} 条已读记录`
      : `共 ${countText} 条已读记录`,
    viewAllLabel: hasMoreRemote
      ? `查看全部已读记录（${countText} 条）`
      : `查看全部已读记录（共 ${countText} 条）`,
  };
}

export function toDisplayReadMarker(
  marker: ReadMarker,
  backfilledMetaByDocId?: ReadonlyMap<string, ReadMarkerMetaLike>,
  activeKeyword = "",
): DisplayReadMarker {
  const docId = repositoryDocId(marker.slug);
  const backfilled = backfilledMetaByDocId?.get(docId);
  const slashIndex = marker.slug.indexOf("/");
  const owner = slashIndex > 0 ? marker.slug.slice(0, slashIndex) : "";
  const name =
    slashIndex > 0 ? marker.slug.slice(slashIndex + 1) : marker.slug;
  const primaryLanguage =
    marker.primaryLanguage?.trim() || backfilled?.primaryLanguage || "";
  const summary = marker.summary?.trim() || backfilled?.summary || "";
  const trimmedKeyword = activeKeyword.trim();
  const slugSegments = buildHighlightedSlugSegments(owner, name, trimmedKeyword);

  return {
    slug: marker.slug,
    owner,
    name,
    ownerSegments: toDisplaySegments(slugSegments.ownerSegments),
    nameSegments: toDisplaySegments(slugSegments.nameSegments),
    primaryLanguage,
    languageColor: primaryLanguage ? getLanguageColor(primaryLanguage) : "",
    summary,
    summarySegments: summary
      ? toDisplaySegments(buildHighlightedTextSegments(summary, trimmedKeyword))
      : [],
    lastReadAt: marker.lastReadAt,
    lastReadAtLabel: formatUtc8DateTime(marker.lastReadAt),
  };
}

export function groupDisplayReadMarkersByTimeBucket(
  items: readonly DisplayReadMarker[],
  referenceTime: Date,
): DisplayReadHistoryGroup[] {
  const grouped = new Map<ReadHistoryTimeBucket, DisplayReadMarker[]>();

  for (const item of items) {
    const bucket = classifyReadMarkerTimeBucket(item.lastReadAt, referenceTime);
    const list = grouped.get(bucket);
    if (list) {
      list.push(item);
    } else {
      grouped.set(bucket, [item]);
    }
  }

  const sections: DisplayReadHistoryGroup[] = [];
  for (const definition of READ_HISTORY_TIME_BUCKET_DEFINITIONS) {
    const bucketItems = grouped.get(definition.bucket);
    if (!bucketItems || bucketItems.length === 0) {
      continue;
    }
    sections.push({
      bucket: definition.bucket,
      label: definition.label,
      hint: definition.hint ?? "",
      count: bucketItems.length,
      items: bucketItems,
    });
  }

  return sections;
}
