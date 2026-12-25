import {
  getLanguageScopeDefinition,
  getPeriodDefinition,
  isLanguageScope,
  isPeriod,
  type BoardKey,
  type LanguageScope,
  type Period,
  type Repository,
} from "./index";
import { isTimestampAtOrAfterWatermark } from "./repository-lifecycle";

export interface ActiveBoardPlacement {
  readonly boardKey: BoardKey;
  readonly period: Period;
  readonly languageScope: LanguageScope;
  readonly rank: number;
}

const PERIOD_SORT_ORDER: Readonly<Record<Period, number>> = {
  daily: 0,
  weekly: 1,
  monthly: 2,
};

function compareActiveBoardPlacements(
  left: ActiveBoardPlacement,
  right: ActiveBoardPlacement,
): number {
  const periodDiff =
    (PERIOD_SORT_ORDER[left.period] ?? Number.MAX_SAFE_INTEGER) -
    (PERIOD_SORT_ORDER[right.period] ?? Number.MAX_SAFE_INTEGER);
  if (periodDiff !== 0) {
    return periodDiff;
  }

  const leftScopeWeight = left.languageScope === "all" ? 0 : 1;
  const rightScopeWeight = right.languageScope === "all" ? 0 : 1;
  if (leftScopeWeight !== rightScopeWeight) {
    return leftScopeWeight - rightScopeWeight;
  }

  if (left.rank !== right.rank) {
    return left.rank - right.rank;
  }

  return left.boardKey.localeCompare(right.boardKey);
}

export function sortActiveBoardPlacements(
  placements: readonly ActiveBoardPlacement[],
): ActiveBoardPlacement[] {
  return [...placements].sort(compareActiveBoardPlacements);
}

export function areActivePlacementsFresh(
  activePlacementsCapturedAt: string | null | undefined,
  latestCycleCapturedAt: string | null | undefined,
): boolean {
  return isTimestampAtOrAfterWatermark(
    activePlacementsCapturedAt,
    latestCycleCapturedAt,
  );
}

function isValidActiveBoardPlacement(
  placement: ActiveBoardPlacement | null | undefined,
): placement is ActiveBoardPlacement {
  return (
    Boolean(placement) &&
    isPeriod(placement?.period) &&
    isLanguageScope(placement?.languageScope) &&
    typeof placement?.rank === "number" &&
    Number.isFinite(placement.rank) &&
    placement.rank > 0
  );
}

export function getFreshActivePlacements(
  repository:
    | Pick<Repository, "activePlacements" | "activePlacementsCapturedAt">
    | null
    | undefined,
  latestCycleCapturedAt: string | null | undefined,
): ActiveBoardPlacement[] {
  if (
    !repository ||
    !Array.isArray(repository.activePlacements) ||
    repository.activePlacements.length === 0 ||
    !areActivePlacementsFresh(
      repository.activePlacementsCapturedAt,
      latestCycleCapturedAt,
    )
  ) {
    return [];
  }
  const validPlacements = repository.activePlacements.filter(
    isValidActiveBoardPlacement,
  );
  if (validPlacements.length === 0) {
    return [];
  }
  return sortActiveBoardPlacements(validPlacements);
}

export function formatBoardKeyLabel(
  boardKey: BoardKey | string | null | undefined,
): string {
  if (typeof boardKey !== "string" || boardKey.length === 0) {
    return "";
  }
  const separatorIndex = boardKey.indexOf(":");
  if (separatorIndex <= 0) {
    return "";
  }
  const rawPeriod = boardKey.slice(0, separatorIndex);
  const rawScope = boardKey.slice(separatorIndex + 1);
  if (!isPeriod(rawPeriod)) {
    return "";
  }
  const periodLabel = getPeriodDefinition(rawPeriod).label;
  if (rawScope === "all") {
    return `全语言${periodLabel}`;
  }
  if (!isLanguageScope(rawScope)) {
    return "";
  }
  return `${getLanguageScopeDefinition(rawScope).label} ${periodLabel}`;
}

export function formatActivePlacementLabel(
  placement: Pick<ActiveBoardPlacement, "period" | "languageScope" | "rank">,
): string {
  const periodLabel = isPeriod(placement.period)
    ? getPeriodDefinition(placement.period).label
    : String(placement.period);
  const rankLabel = `#${String(placement.rank).padStart(2, "0")}`;
  if (placement.languageScope === "all") {
    return `${periodLabel} ${rankLabel}`;
  }
  const languageLabel = isLanguageScope(placement.languageScope)
    ? getLanguageScopeDefinition(placement.languageScope).label
    : String(placement.languageScope);
  return `${languageLabel} ${periodLabel} ${rankLabel}`;
}
