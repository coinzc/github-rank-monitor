import {
  repositoryDocId,
  type BaselineSnapshot,
  type Period,
  type PeriodAppearanceCounter,
  type RankEntry,
} from "./index";
import { getPeriodBucketKey, type DateKey } from "./utc8-calendar";

export type BaseRankEntry = Omit<
  RankEntry,
  "rankDelta" | "isNewEntry" | "consecutiveDays" | "cumulativeAppearances"
>;

export interface ComputeRankMetricsInput {
  readonly period: Period;
  readonly dateKey: DateKey;
  readonly entries: readonly BaseRankEntry[];
  readonly baselineSnapshot: BaselineSnapshot | null;
  readonly priorAppearancesByDocId?: ReadonlyMap<
    string,
    PeriodAppearanceCounter
  >;
}

export interface ComputeRankMetricsResult {
  readonly entries: RankEntry[];
  readonly updatedAppearancesByDocId: Map<string, PeriodAppearanceCounter>;
}

export function computeRankMetrics(
  input: ComputeRankMetricsInput,
): ComputeRankMetricsResult {
  const baselineByDocId = new Map<string, RankEntry>();
  if (input.baselineSnapshot) {
    for (const entry of input.baselineSnapshot.entries) {
      baselineByDocId.set(repositoryDocId(entry.slug), entry);
    }
  }

  const isColdStart = input.baselineSnapshot === null;
  const currentBucket = getPeriodBucketKey(input.period, input.dateKey);
  const updatedAppearancesByDocId = new Map<string, PeriodAppearanceCounter>();

  const entries = input.entries.map((entry): RankEntry => {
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

    const prior = input.priorAppearancesByDocId?.get(docId);
    const nextCounter: PeriodAppearanceCounter =
      prior && prior.lastPeriodBucket === currentBucket
        ? prior
        : {
            count: (prior?.count ?? 0) + 1,
            lastPeriodBucket: currentBucket,
          };
    updatedAppearancesByDocId.set(docId, nextCounter);

    return {
      ...entry,
      rankDelta,
      isNewEntry,
      consecutiveDays: null,
      cumulativeAppearances: nextCounter.count,
    };
  });

  return { entries, updatedAppearancesByDocId };
}
