import {
  getLanguageScopeDefinition,
  getPeriodDefinition,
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
  return sortActiveBoardPlacements(repository.activePlacements);
}

export function formatActivePlacementLabel(
  placement: Pick<ActiveBoardPlacement, "period" | "languageScope" | "rank">,
): string {
  const periodLabel = getPeriodDefinition(placement.period).label;
  const rankLabel = `#${String(placement.rank).padStart(2, "0")}`;
  if (placement.languageScope === "all") {
    return `${periodLabel} ${rankLabel}`;
  }
  const languageLabel = getLanguageScopeDefinition(
    placement.languageScope,
  ).label;
  return `${languageLabel} ${periodLabel} ${rankLabel}`;
}
