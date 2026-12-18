import { shiftUtc8DateKey, type DateKey } from "./utc8-calendar";

export const TRAJECTORY_WINDOW_DAYS = 30;

export interface TrajectoryPoint {
  readonly dateKey: DateKey;
  readonly bestRank: number;
  readonly totalStars: number;
}

export interface ProjectedTrajectoryPoint {
  readonly dateKey: DateKey;
  readonly dateLabel: string;
  readonly bestRank: number;
  readonly totalStars: number;
  readonly xRatio: number;
  readonly rankYRatio: number;
  readonly starsYRatio: number;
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

export function upsertTrajectoryPoint(
  existing: readonly TrajectoryPoint[] | undefined,
  nextPoint: TrajectoryPoint,
  referenceDateKey: DateKey,
): TrajectoryPoint[] {
  const cutoffDateKey = getWindowCutoffDateKey(referenceDateKey);
  const byDate = new Map<DateKey, TrajectoryPoint>();

  for (const point of existing ?? []) {
    if (point.dateKey < cutoffDateKey || point.dateKey > referenceDateKey) {
      continue;
    }
    byDate.set(point.dateKey, point);
  }

  if (
    nextPoint.dateKey >= cutoffDateKey &&
    nextPoint.dateKey <= referenceDateKey
  ) {
    const previous = byDate.get(nextPoint.dateKey);
    byDate.set(
      nextPoint.dateKey,
      previous
        ? {
            dateKey: nextPoint.dateKey,
            bestRank: Math.min(previous.bestRank, nextPoint.bestRank),
            totalStars: Math.max(previous.totalStars, nextPoint.totalStars),
          }
        : nextPoint,
    );
  }

  return [...byDate.values()].sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey),
  );
}

export function projectTrajectorySeries(
  trajectory: readonly TrajectoryPoint[] | undefined,
  referenceDateKey: DateKey,
): TrajectoryChartSeries {
  const cutoffDateKey = getWindowCutoffDateKey(referenceDateKey);
  const byDate = new Map<DateKey, TrajectoryPoint>();

  for (const point of trajectory ?? []) {
    if (point.dateKey < cutoffDateKey || point.dateKey > referenceDateKey) {
      continue;
    }
    const existing = byDate.get(point.dateKey);
    byDate.set(
      point.dateKey,
      existing
        ? {
            dateKey: point.dateKey,
            bestRank: Math.min(existing.bestRank, point.bestRank),
            totalStars: Math.max(existing.totalStars, point.totalStars),
          }
        : point,
    );
  }

  const ordered = [...byDate.values()].sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey),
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

  const points: ProjectedTrajectoryPoint[] = ordered.map((point, index) => ({
    dateKey: point.dateKey,
    dateLabel: point.dateKey.slice(5),
    bestRank: point.bestRank,
    totalStars: point.totalStars,
    xRatio: count === 1 ? 0.5 : index / (count - 1),
    rankYRatio: rankSpan === 0 ? 0.5 : (point.bestRank - bestRank) / rankSpan,
    starsYRatio:
      starSpan === 0 ? 0.5 : (maxStars - point.totalStars) / starSpan,
  }));

  return {
    points,
    minStars,
    maxStars,
    bestRank,
    worstRank,
  };
}
