import {
  compareByNativeRank,
  computeSurgeRatio,
  normalizeNonNegativeMetric,
} from "./board-projection";
import {
  LANGUAGE_SCOPE_DEFINITIONS,
  getLanguageScopeDefinition,
  type LanguageScope,
  type RankEntry,
  type RepositorySlug,
} from "./index";

const OBSERVATORY_TOP_LANGUAGE_COUNT = 3;
const OTHER_LANGUAGE_BUCKET_KEY = "__other__";

export interface ComputeObservatoryPulseOptions {
  readonly languageScope: LanguageScope;
  readonly isColdStart: boolean;
}

export interface ObservatoryLanguageShare {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly sharePct: number;
  readonly languageScope: LanguageScope | null;
  readonly isOther: boolean;
}

export interface ObservatoryBeacon {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly rank: number;
}

export interface ObservatoryGainBeacon extends ObservatoryBeacon {
  readonly starsGained: number;
}

export interface ObservatoryClimberBeacon extends ObservatoryBeacon {
  readonly rankDelta: number;
}

export interface ObservatorySupernovaBeacon extends ObservatoryBeacon {
  readonly surgeRatio: number;
  readonly starsGained: number;
}

export interface ObservatoryPulse {
  readonly entryCount: number;
  readonly totalStarsGained: number;
  readonly languageShares: readonly ObservatoryLanguageShare[];
  readonly topGain: ObservatoryGainBeacon | null;
  readonly topClimber: ObservatoryClimberBeacon | null;
  readonly topSupernova: ObservatorySupernovaBeacon | null;
}

interface ShareBucket {
  readonly key: string;
  readonly label: string;
  readonly languageScope: LanguageScope | null;
  readonly isOther: boolean;
  count: number;
}

interface NamedLanguageBucket extends ShareBucket {
  totalStarsGained: number;
  bestRank: number;
}

let trackedLanguageScopeLookup: ReadonlyMap<string, LanguageScope> | null =
  null;

function getTrackedLanguageScopeLookup(): ReadonlyMap<string, LanguageScope> {
  if (trackedLanguageScopeLookup !== null) {
    return trackedLanguageScopeLookup;
  }
  const map = new Map<string, LanguageScope>();
  for (const definition of LANGUAGE_SCOPE_DEFINITIONS) {
    if (definition.scope === "all") {
      continue;
    }
    map.set(definition.scope.toLowerCase(), definition.scope);
    map.set(definition.label.toLowerCase(), definition.scope);
  }
  map.set("jupyter notebook", "jupyter-notebook");
  trackedLanguageScopeLookup = map;
  return map;
}

function resolveTrackedLanguageScope(
  primaryLanguage: string | null | undefined,
): LanguageScope | null {
  if (typeof primaryLanguage !== "string") {
    return null;
  }
  const normalized = primaryLanguage.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return getTrackedLanguageScopeLookup().get(normalized) ?? null;
}

function allocateSharePercentages(
  buckets: readonly ShareBucket[],
  totalCount: number,
): ObservatoryLanguageShare[] {
  const allocations = buckets.map((bucket, index) => {
    const exact = (bucket.count / totalCount) * 100;
    const floor = Math.floor(exact);
    return {
      bucket,
      index,
      sharePct: floor,
      remainder: exact - floor,
    };
  });

  const allocatedSum = allocations.reduce((sum, item) => sum + item.sharePct, 0);
  const deficit = 100 - allocatedSum;

  if (deficit > 0) {
    const rankedByRemainder = [...allocations].sort((left, right) => {
      const remainderDiff = right.remainder - left.remainder;
      if (Math.abs(remainderDiff) > 1e-12) {
        return remainderDiff;
      }
      if (left.bucket.isOther !== right.bucket.isOther) {
        return left.bucket.isOther ? 1 : -1;
      }
      return left.index - right.index;
    });

    for (let i = 0; i < deficit && i < rankedByRemainder.length; i += 1) {
      rankedByRemainder[i]!.sharePct += 1;
    }
  }

  return allocations.map(({ bucket, sharePct }) => ({
    key: bucket.key,
    label: bucket.label,
    count: bucket.count,
    sharePct,
    languageScope: bucket.languageScope,
    isOther: bucket.isOther,
  }));
}

function computeLanguageShares(
  entries: readonly RankEntry[],
): ObservatoryLanguageShare[] {
  const namedBuckets = new Map<string, NamedLanguageBucket>();
  let otherCount = 0;

  for (const entry of entries) {
    const gain = normalizeNonNegativeMetric(entry.starsGained);
    const trimmed =
      typeof entry.primaryLanguage === "string"
        ? entry.primaryLanguage.trim()
        : "";
    if (!trimmed) {
      otherCount += 1;
      continue;
    }

    const trackedScope = resolveTrackedLanguageScope(trimmed);
    const key = trackedScope ?? `lang:${trimmed.toLowerCase()}`;
    const label = trackedScope
      ? getLanguageScopeDefinition(trackedScope).label
      : trimmed;

    const existing = namedBuckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.totalStarsGained += gain;
      existing.bestRank = Math.min(existing.bestRank, entry.rank);
    } else {
      namedBuckets.set(key, {
        key,
        label,
        languageScope: trackedScope,
        isOther: false,
        count: 1,
        totalStarsGained: gain,
        bestRank: entry.rank,
      });
    }
  }

  const sortedNamed = Array.from(namedBuckets.values()).sort((left, right) => {
    if (right.count !== left.count) {
      return right.count - left.count;
    }
    if (right.totalStarsGained !== left.totalStarsGained) {
      return right.totalStarsGained - left.totalStarsGained;
    }
    if (left.bestRank !== right.bestRank) {
      return left.bestRank - right.bestRank;
    }
    return left.label.localeCompare(right.label);
  });

  const topBuckets = sortedNamed.slice(0, OBSERVATORY_TOP_LANGUAGE_COUNT);
  for (const overflow of sortedNamed.slice(OBSERVATORY_TOP_LANGUAGE_COUNT)) {
    otherCount += overflow.count;
  }

  const finalBuckets: ShareBucket[] = [...topBuckets];
  if (otherCount > 0) {
    finalBuckets.push({
      key: OTHER_LANGUAGE_BUCKET_KEY,
      label: "其他",
      languageScope: null,
      isOther: true,
      count: otherCount,
    });
  }

  return allocateSharePercentages(finalBuckets, entries.length);
}

function toBeaconBase(entry: RankEntry): ObservatoryBeacon {
  return {
    slug: entry.slug,
    owner: entry.owner,
    name: entry.name,
    rank: entry.rank,
  };
}

function isBetterGainAndRank(
  candidate: RankEntry,
  winner: RankEntry,
  candidateGain: number,
  winnerGain: number,
): boolean {
  return (
    candidateGain > winnerGain ||
    (candidateGain === winnerGain && compareByNativeRank(candidate, winner) < 0)
  );
}

function selectTopGainBeacon(
  entries: readonly RankEntry[],
): ObservatoryGainBeacon | null {
  let winner: RankEntry | null = null;
  let winnerGain = 0;

  for (const entry of entries) {
    const gain = normalizeNonNegativeMetric(entry.starsGained);
    if (gain <= 0) {
      continue;
    }
    if (
      winner === null ||
      isBetterGainAndRank(entry, winner, gain, winnerGain)
    ) {
      winner = entry;
      winnerGain = gain;
    }
  }

  if (winner === null) {
    return null;
  }

  return {
    ...toBeaconBase(winner),
    starsGained: winnerGain,
  };
}

function selectTopClimberBeacon(
  entries: readonly RankEntry[],
  isColdStart: boolean,
): ObservatoryClimberBeacon | null {
  if (isColdStart) {
    return null;
  }

  let winner: RankEntry | null = null;
  let winnerDelta = 0;
  let winnerGain = 0;

  for (const entry of entries) {
    if (
      entry.isNewEntry === true ||
      typeof entry.rankDelta !== "number" ||
      !Number.isFinite(entry.rankDelta) ||
      entry.rankDelta <= 0
    ) {
      continue;
    }

    const gain = normalizeNonNegativeMetric(entry.starsGained);
    if (
      winner === null ||
      entry.rankDelta > winnerDelta ||
      (entry.rankDelta === winnerDelta &&
        isBetterGainAndRank(entry, winner, gain, winnerGain))
    ) {
      winner = entry;
      winnerDelta = entry.rankDelta;
      winnerGain = gain;
    }
  }

  if (winner === null) {
    return null;
  }

  return {
    ...toBeaconBase(winner),
    rankDelta: winnerDelta,
  };
}

function selectTopSupernovaBeacon(
  entries: readonly RankEntry[],
): ObservatorySupernovaBeacon | null {
  let winner: RankEntry | null = null;
  let winnerSurge = 0;
  let winnerGain = 0;

  for (const entry of entries) {
    const surgeRatio = computeSurgeRatio(entry);
    if (surgeRatio <= 0) {
      continue;
    }

    const gain = normalizeNonNegativeMetric(entry.starsGained);
    if (
      winner === null ||
      surgeRatio > winnerSurge ||
      (surgeRatio === winnerSurge &&
        isBetterGainAndRank(entry, winner, gain, winnerGain))
    ) {
      winner = entry;
      winnerSurge = surgeRatio;
      winnerGain = gain;
    }
  }

  if (winner === null) {
    return null;
  }

  return {
    ...toBeaconBase(winner),
    surgeRatio: winnerSurge,
    starsGained: winnerGain,
  };
}

export function computeObservatoryPulse(
  entries: readonly RankEntry[],
  options: ComputeObservatoryPulseOptions,
): ObservatoryPulse | null {
  if (entries.length === 0) {
    return null;
  }

  let totalStarsGained = 0;
  for (const entry of entries) {
    totalStarsGained += normalizeNonNegativeMetric(entry.starsGained);
  }

  return {
    entryCount: entries.length,
    totalStarsGained,
    languageShares:
      options.languageScope === "all" ? computeLanguageShares(entries) : [],
    topGain: selectTopGainBeacon(entries),
    topClimber: selectTopClimberBeacon(entries, options.isColdStart),
    topSupernova: selectTopSupernovaBeacon(entries),
  };
}
