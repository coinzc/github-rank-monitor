import type { BoardKey } from "./index";
import {
  diffUtc8DateKeys,
  shiftUtc8DateKey,
  type DateKey,
} from "./utc8-calendar";

export const TRAJECTORY_WINDOW_DAYS = 30;
export const MAX_RANK_ENTRY_RECENT_STARS = 7;

export interface TrajectoryPoint {
  readonly dateKey: DateKey;
  readonly bestRank: number;
  readonly totalStars: number;
  readonly isDailyRank?: boolean;
  readonly boardKey?: BoardKey;
}

export interface ProjectedTrajectoryPoint {
  readonly dateKey: DateKey;
  readonly dateLabel: string;
  readonly bestRank: number;
  readonly totalStars: number;
  readonly boardKey?: BoardKey;
  readonly xRatio: number;
  readonly rankYRatio: number;
  readonly starsYRatio: number;
  readonly gapDaysFromPrevious: number;
}

export interface TrajectoryChartSeries {
  readonly points: readonly ProjectedTrajectoryPoint[];
  readonly minStars: number;
  readonly maxStars: number;
  readonly bestRank: number;
  readonly worstRank: number;
}

function getWindowCutoffDateKey(referenceDateKey: DateKey): DateKey {
  return shiftUtc8DateKey(referenceDateKey, -(TRAJECTORY_WINDOW_DAYS - 1));
}

function mergeSameDayPoint(
  previous: TrajectoryPoint,
  incoming: TrajectoryPoint,
): TrajectoryPoint {
  const prevIsDaily = previous.isDailyRank !== false;
  const nextIsDaily = incoming.isDailyRank !== false;

  let bestRank: number;
  let isDailyRank: boolean;
  let boardKey: BoardKey | undefined;
  if (prevIsDaily && !nextIsDaily) {
    bestRank = previous.bestRank;
    isDailyRank = true;
    boardKey = previous.boardKey;
  } else if (!prevIsDaily && nextIsDaily) {
    bestRank = incoming.bestRank;
    isDailyRank = true;
    boardKey = incoming.boardKey;
  } else if (incoming.bestRank < previous.bestRank) {
    bestRank = incoming.bestRank;
    isDailyRank = prevIsDaily;
    boardKey = incoming.boardKey ?? previous.boardKey;
  } else if (previous.bestRank < incoming.bestRank) {
    bestRank = previous.bestRank;
    isDailyRank = prevIsDaily;
    boardKey = previous.boardKey ?? incoming.boardKey;
  } else {
    bestRank = previous.bestRank;
    isDailyRank = prevIsDaily;
    if (incoming.boardKey?.endsWith(":all")) {
      boardKey = incoming.boardKey;
    } else {
      boardKey = previous.boardKey ?? incoming.boardKey;
    }
  }

  return {
    dateKey: incoming.dateKey,
    bestRank,
    totalStars: incoming.totalStars,
    ...(isDailyRank ? {} : { isDailyRank: false }),
    ...(boardKey ? { boardKey } : {}),
  };
}

function normalizeTrajectoryWindow(
  points: readonly TrajectoryPoint[],
  referenceDateKey: DateKey,
  allowFutureDates: boolean,
): TrajectoryPoint[] {
  let effectiveReference = referenceDateKey;
  if (allowFutureDates) {
    for (const point of points) {
      if (point.dateKey > effectiveReference) {
        effectiveReference = point.dateKey;
      }
    }
  }

  const cutoffDateKey = getWindowCutoffDateKey(effectiveReference);
  const byDate = new Map<DateKey, TrajectoryPoint>();

  for (const point of points) {
    if (point.dateKey < cutoffDateKey) {
      continue;
    }
    if (!allowFutureDates && point.dateKey > effectiveReference) {
      continue;
    }

    const previous = byDate.get(point.dateKey);
    byDate.set(
      point.dateKey,
      previous ? mergeSameDayPoint(previous, point) : point,
    );
  }

  return [...byDate.values()].sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey),
  );
}

export function upsertTrajectoryPoint(
  existing: readonly TrajectoryPoint[] | undefined,
  nextPoint: TrajectoryPoint,
  referenceDateKey: DateKey,
): TrajectoryPoint[] {
  return normalizeTrajectoryWindow(
    [...(existing ?? []), nextPoint],
    referenceDateKey,
    false,
  );
}

export function extractRecentTrajectoryStars(
  existing: readonly TrajectoryPoint[] | undefined,
  dateKey: DateKey,
  totalStars: number,
  maxPoints: number = MAX_RANK_ENTRY_RECENT_STARS,
): number[] {
  if (!Number.isFinite(totalStars) || totalStars < 0 || maxPoints <= 0) {
    return [];
  }
  const merged = upsertTrajectoryPoint(
    existing,
    {
      dateKey,
      bestRank: 1,
      totalStars,
    },
    dateKey,
  );
  const sliced = merged.slice(-maxPoints);
  return sliced
    .map((point) => point.totalStars)
    .filter((value) => Number.isFinite(value) && value >= 0);
}

export function projectTrajectorySeries(
  trajectory: readonly TrajectoryPoint[] | undefined,
  referenceDateKey: DateKey,
): TrajectoryChartSeries {
  const ordered = normalizeTrajectoryWindow(
    trajectory ?? [],
    referenceDateKey,
    true,
  );

  if (ordered.length === 0) {
    return {
      points: [],
      minStars: 0,
      maxStars: 0,
      bestRank: 0,
      worstRank: 0,
    };
  }

  let minStars = ordered[0]!.totalStars;
  let maxStars = ordered[0]!.totalStars;
  let bestRank = ordered[0]!.bestRank;
  let worstRank = ordered[0]!.bestRank;

  for (const point of ordered) {
    if (point.totalStars < minStars) minStars = point.totalStars;
    if (point.totalStars > maxStars) maxStars = point.totalStars;
    if (point.bestRank < bestRank) bestRank = point.bestRank;
    if (point.bestRank > worstRank) worstRank = point.bestRank;
  }

  const starSpan = maxStars - minStars;
  const rankSpan = worstRank - bestRank;
  const count = ordered.length;
  const firstDateKey = ordered[0]!.dateKey;
  const lastDateKey = ordered[count - 1]!.dateKey;
  const totalDaySpan =
    count > 1 ? diffUtc8DateKeys(firstDateKey, lastDateKey) : 0;

  const points: ProjectedTrajectoryPoint[] = ordered.map((point, index) => {
    const gapDaysFromPrevious =
      index === 0
        ? 0
        : Math.max(0, diffUtc8DateKeys(ordered[index - 1]!.dateKey, point.dateKey));
    const xRatio =
      count === 1
        ? 0.5
        : totalDaySpan > 0
          ? diffUtc8DateKeys(firstDateKey, point.dateKey) / totalDaySpan
          : index / (count - 1);

    return {
      dateKey: point.dateKey,
      dateLabel: point.dateKey.slice(5),
      bestRank: point.bestRank,
      totalStars: point.totalStars,
      ...(point.boardKey ? { boardKey: point.boardKey } : {}),
      xRatio,
      rankYRatio: rankSpan === 0 ? 0.5 : (point.bestRank - bestRank) / rankSpan,
      starsYRatio:
        starSpan === 0 ? 0.5 : (maxStars - point.totalStars) / starSpan,
      gapDaysFromPrevious,
    };
  });

  return {
    points,
    minStars,
    maxStars,
    bestRank,
    worstRank,
  };
}

export function findNearestTrajectoryPointIndex(
  points: readonly Pick<ProjectedTrajectoryPoint, "xRatio">[],
  targetXRatio: number,
): number {
  if (points.length === 0 || !Number.isFinite(targetXRatio)) {
    return -1;
  }
  if (points.length === 1) {
    return 0;
  }

  const clamped = Math.min(1, Math.max(0, targetXRatio));
  let nearestIndex = 0;
  let nearestDistance = Math.abs(points[0]!.xRatio - clamped);

  for (let index = 1; index < points.length; index += 1) {
    const distance = Math.abs(points[index]!.xRatio - clamped);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = index;
    }
  }

  return nearestIndex;
}
