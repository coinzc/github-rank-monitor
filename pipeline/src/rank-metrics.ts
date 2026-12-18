import {
  getPeriodBucketKey,
  repositoryDocId,
  type DateKey,
  type Period,
  type RankEntry,
  type RepositorySlug,
  type Snapshot,
} from "@github-rank-monitor/shared";

export interface BaseRankEntry {
  readonly rank: number;
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly starsGained: number;
  readonly description: string | null;
}

export interface ComputeRankMetricsInput {
  readonly period: Period;
  readonly dateKey: DateKey;
  readonly entries: readonly BaseRankEntry[];
  readonly baselineSnapshot: Snapshot | null;
  readonly dailyArchives: readonly Snapshot[];
}

function buildPriorPeriodBuckets(
  period: Period,
  currentDateKey: DateKey,
  dailyArchives: readonly Snapshot[],
): Map<string, Set<string>> {
  const currentBucket = getPeriodBucketKey(period, currentDateKey);
  const bucketsByRepository = new Map<string, Set<string>>();

  for (const snapshot of dailyArchives) {
    const bucket = getPeriodBucketKey(period, snapshot.dateKey);
    if (bucket === currentBucket || snapshot.dateKey >= currentDateKey) {
      continue;
    }

    for (const entry of snapshot.entries) {
      const docId = repositoryDocId(entry.slug);
      let buckets = bucketsByRepository.get(docId);
      if (!buckets) {
        buckets = new Set<string>();
        bucketsByRepository.set(docId, buckets);
      }
      buckets.add(bucket);
    }
  }

  return bucketsByRepository;
}

export function computeRankMetrics(
  input: ComputeRankMetricsInput,
): RankEntry[] {
  const baselineByDocId = new Map<string, RankEntry>();
  if (input.baselineSnapshot) {
    for (const entry of input.baselineSnapshot.entries) {
      baselineByDocId.set(repositoryDocId(entry.slug), entry);
    }
  }

  const priorPeriodBuckets =
    input.period === "daily"
      ? null
      : buildPriorPeriodBuckets(
          input.period,
          input.dateKey,
          input.dailyArchives,
        );

  const isColdStart = input.baselineSnapshot === null;

  return input.entries.map((entry) => {
    const docId = repositoryDocId(entry.slug);
    const baselineEntry = baselineByDocId.get(docId);

    const isNewEntry = !isColdStart && baselineEntry === undefined;
    const rankDelta =
      !isColdStart && baselineEntry !== undefined
        ? baselineEntry.rank - entry.rank
        : null;

    if (input.period === "daily") {
      const consecutiveDays = baselineEntry
        ? (baselineEntry.consecutiveDays ?? 1) + 1
        : 1;
      return {
        ...entry,
        rankDelta,
        isNewEntry,
        consecutiveDays,
        cumulativeAppearances: null,
      };
    }

    const priorCount = priorPeriodBuckets?.get(docId)?.size ?? 0;
    return {
      ...entry,
      rankDelta,
      isNewEntry,
      consecutiveDays: null,
      cumulativeAppearances: priorCount + 1,
    };
  });
}
