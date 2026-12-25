import { describe, expect, test } from "vitest";
import {
  diffUtc8DateKeys,
  extractRecentTrajectoryStars,
  findNearestTrajectoryPointIndex,
  projectTrajectorySeries,
  upsertTrajectoryPoint,
  type TrajectoryPoint,
} from "../src/index";

describe("upsertTrajectoryPoint", () => {
  test("merges same-day captures keeping best rank and latest stars, sorts ascending, and drops points older than 30 days", () => {
    const existing: TrajectoryPoint[] = [
      { dateKey: "2026-11-18", bestRank: 5, totalStars: 9000 }, // 30 days before Dec 18 -> pruned (outside 30-day window [Nov 19..Dec 18])
      { dateKey: "2026-11-19", bestRank: 8, totalStars: 9500 }, // exactly inside 30-day window
      { dateKey: "2026-12-18", bestRank: 7, totalStars: 12000 },
    ];

    const updated = upsertTrajectoryPoint(
      existing,
      { dateKey: "2026-12-18", bestRank: 2, totalStars: 12350 },
      "2026-12-18",
    );

    expect(updated).toEqual([
      { dateKey: "2026-11-19", bestRank: 8, totalStars: 9500 },
      { dateKey: "2026-12-18", bestRank: 2, totalStars: 12350 },
    ]);
  });

  test("preserves daily rank over non-daily fallback rank across same-day merges and keeps latest totalStars", () => {
    const afterDaily = upsertTrajectoryPoint(
      [],
      { dateKey: "2026-12-18", bestRank: 5, totalStars: 12500 },
      "2026-12-18",
    );
    const afterWeeklyFallback = upsertTrajectoryPoint(
      afterDaily,
      {
        dateKey: "2026-12-18",
        bestRank: 1,
        totalStars: 12480,
        isDailyRank: false,
      },
      "2026-12-18",
    );

    expect(afterWeeklyFallback).toEqual([
      { dateKey: "2026-12-18", bestRank: 5, totalStars: 12480 },
    ]);

    const afterFallbackFirst = upsertTrajectoryPoint(
      [],
      {
        dateKey: "2026-12-18",
        bestRank: 1,
        totalStars: 12400,
        isDailyRank: false,
      },
      "2026-12-18",
    );
    const replacedByDaily = upsertTrajectoryPoint(
      afterFallbackFirst,
      { dateKey: "2026-12-18", bestRank: 5, totalStars: 12450 },
      "2026-12-18",
    );

    expect(replacedByDaily).toEqual([
      { dateKey: "2026-12-18", bestRank: 5, totalStars: 12450 },
    ]);
  });

  test("preserves boardKey attribution through same-day merges and series projection without breaking legacy points", () => {
    const afterDailyAll = upsertTrajectoryPoint(
      [],
      {
        dateKey: "2026-12-18",
        bestRank: 4,
        totalStars: 12000,
        boardKey: "daily:all",
      },
      "2026-12-18",
    );
    const afterBetterDailyPython = upsertTrajectoryPoint(
      afterDailyAll,
      {
        dateKey: "2026-12-18",
        bestRank: 1,
        totalStars: 12100,
        boardKey: "daily:python",
      },
      "2026-12-18",
    );
    expect(afterBetterDailyPython).toEqual([
      {
        dateKey: "2026-12-18",
        bestRank: 1,
        totalStars: 12100,
        boardKey: "daily:python",
      },
    ]);

    const afterWorseDailyRust = upsertTrajectoryPoint(
      afterBetterDailyPython,
      {
        dateKey: "2026-12-18",
        bestRank: 6,
        totalStars: 12200,
        boardKey: "daily:rust",
      },
      "2026-12-18",
    );
    expect(afterWorseDailyRust).toEqual([
      {
        dateKey: "2026-12-18",
        bestRank: 1,
        totalStars: 12200,
        boardKey: "daily:python",
      },
    ]);

    const projected = projectTrajectorySeries(
      [
        { dateKey: "2026-12-17", bestRank: 5, totalStars: 11800 },
        afterWorseDailyRust[0]!,
      ],
      "2026-12-18",
    );
    expect(projected.points[0]?.boardKey).toBeUndefined();
    expect(projected.points[1]?.boardKey).toBe("daily:python");
  });
});

describe("projectTrajectorySeries", () => {
  test("keeps the newest recorded point when client clock lags slightly across UTC+8 midnight", () => {
    const series = projectTrajectorySeries(
      [{ dateKey: "2026-12-19", bestRank: 2, totalStars: 5000 }],
      "2026-12-18",
    );

    expect(series.points).toHaveLength(1);
    expect(series.points[0]?.dateKey).toBe("2026-12-19");
  });
  test("projects calendar-proportional xRatio and gapDaysFromPrevious across sparse UTC+8 dates without synthetic interpolation", () => {
    const trajectory: TrajectoryPoint[] = [
      { dateKey: "2026-11-10", bestRank: 15, totalStars: 5000 }, // older than 30 days -> excluded
      { dateKey: "2026-12-15", bestRank: 4, totalStars: 15000 },
      { dateKey: "2026-12-01", bestRank: 10, totalStars: 10000 },
      { dateKey: "2026-12-18", bestRank: 1, totalStars: 20000 },
    ];

    const series = projectTrajectorySeries(trajectory, "2026-12-18");

    expect(series.minStars).toBe(10000);
    expect(series.maxStars).toBe(20000);
    expect(series.bestRank).toBe(1);
    expect(series.worstRank).toBe(10);
    expect(series.points).toEqual([
      {
        dateKey: "2026-12-01",
        dateLabel: "12-01",
        bestRank: 10,
        totalStars: 10000,
        xRatio: 0,
        rankYRatio: 1,
        starsYRatio: 1,
        gapDaysFromPrevious: 0,
      },
      {
        dateKey: "2026-12-15",
        dateLabel: "12-15",
        bestRank: 4,
        totalStars: 15000,
        xRatio: 14 / 17,
        rankYRatio: (4 - 1) / (10 - 1),
        starsYRatio: 0.5,
        gapDaysFromPrevious: 14,
      },
      {
        dateKey: "2026-12-18",
        dateLabel: "12-18",
        bestRank: 1,
        totalStars: 20000,
        xRatio: 1,
        rankYRatio: 0,
        starsYRatio: 0,
        gapDaysFromPrevious: 3,
      },
    ]);
  });

  test("distinguishes contiguous consecutive UTC+8 days (gapDaysFromPrevious === 1) from multi-day unranked gaps (> 1) across month boundaries", () => {
    const trajectory: TrajectoryPoint[] = [
      { dateKey: "2026-11-30", bestRank: 8, totalStars: 1000 },
      { dateKey: "2026-12-01", bestRank: 6, totalStars: 1200 },
      { dateKey: "2026-12-02", bestRank: 5, totalStars: 1400 },
      { dateKey: "2026-12-06", bestRank: 2, totalStars: 2000 },
    ];

    const series = projectTrajectorySeries(trajectory, "2026-12-06");

    expect(series.points.map((point) => point.gapDaysFromPrevious)).toEqual([
      0, 1, 1, 4,
    ]);
    expect(series.points.map((point) => point.xRatio)).toEqual([
      0,
      1 / 6,
      2 / 6,
      1,
    ]);
  });

  test("handles empty and single-point histories without division-by-zero NaN", () => {
    expect(projectTrajectorySeries([], "2026-12-18")).toEqual({
      points: [],
      minStars: 0,
      maxStars: 0,
      bestRank: 0,
      worstRank: 0,
    });

    const single = projectTrajectorySeries(
      [{ dateKey: "2026-12-18", bestRank: 3, totalStars: 8400 }],
      "2026-12-18",
    );

    expect(single).toEqual({
      points: [
        {
          dateKey: "2026-12-18",
          dateLabel: "12-18",
          bestRank: 3,
          totalStars: 8400,
          xRatio: 0.5,
          rankYRatio: 0.5,
          starsYRatio: 0.5,
          gapDaysFromPrevious: 0,
        },
      ],
      minStars: 8400,
      maxStars: 8400,
      bestRank: 3,
      worstRank: 3,
    });
  });
});

describe("findNearestTrajectoryPointIndex", () => {
  test("returns -1 for empty series or non-finite targetXRatio and 0 for single-point series", () => {
    expect(findNearestTrajectoryPointIndex([], 0.5)).toBe(-1);

    const single = projectTrajectorySeries(
      [{ dateKey: "2026-12-18", bestRank: 3, totalStars: 8400 }],
      "2026-12-18",
    );
    expect(findNearestTrajectoryPointIndex(single.points, 0)).toBe(0);
    expect(findNearestTrajectoryPointIndex(single.points, 1)).toBe(0);
    expect(findNearestTrajectoryPointIndex(single.points, Number.NaN)).toBe(-1);
    expect(
      findNearestTrajectoryPointIndex(single.points, Number.POSITIVE_INFINITY),
    ).toBe(-1);
  });

  test("diffUtc8DateKeys computes signed calendar day differences across leap years and year boundaries", () => {
    expect(diffUtc8DateKeys("2026-12-18", "2026-12-18")).toBe(0);
    expect(diffUtc8DateKeys("2026-12-20", "2026-12-18")).toBe(-2);
    expect(diffUtc8DateKeys("2024-02-28", "2024-03-01")).toBe(2);
    expect(diffUtc8DateKeys("2025-12-30", "2026-01-02")).toBe(3);
  });

  test("snaps touch xRatio to the nearest recorded point across uneven calendar gaps", () => {
    // Points at xRatio: 0 (Dec 01), 14/17 ~= 0.8235 (Dec 15), 1 (Dec 18)
    const series = projectTrajectorySeries(
      [
        { dateKey: "2026-12-01", bestRank: 10, totalStars: 10000 },
        { dateKey: "2026-12-15", bestRank: 4, totalStars: 15000 },
        { dateKey: "2026-12-18", bestRank: 1, totalStars: 20000 },
      ],
      "2026-12-18",
    );

    expect(findNearestTrajectoryPointIndex(series.points, -0.2)).toBe(0);
    expect(findNearestTrajectoryPointIndex(series.points, 0.35)).toBe(0);
    expect(findNearestTrajectoryPointIndex(series.points, 0.5)).toBe(1);
    expect(findNearestTrajectoryPointIndex(series.points, 0.85)).toBe(1);
    expect(findNearestTrajectoryPointIndex(series.points, 0.95)).toBe(2);
    expect(findNearestTrajectoryPointIndex(series.points, 1.4)).toBe(2);
  });
});

describe("extractRecentTrajectoryStars", () => {
  test("merges current day stars, enforces chronological 30-day window, and caps at trailing 7 points", () => {
    const existing: TrajectoryPoint[] = [
      { dateKey: "2026-11-10", bestRank: 10, totalStars: 500 }, // outside 30-day window -> dropped
      { dateKey: "2026-12-10", bestRank: 5, totalStars: 1000 },
      { dateKey: "2026-12-11", bestRank: 4, totalStars: 1200 },
      { dateKey: "2026-12-12", bestRank: 4, totalStars: 1400 },
      { dateKey: "2026-12-13", bestRank: 3, totalStars: 1600 },
      { dateKey: "2026-12-14", bestRank: 3, totalStars: 1900 },
      { dateKey: "2026-12-15", bestRank: 2, totalStars: 2200 },
      { dateKey: "2026-12-16", bestRank: 2, totalStars: 2500 },
      { dateKey: "2026-12-17", bestRank: 1, totalStars: 2800 },
      { dateKey: "2026-12-18", bestRank: 1, totalStars: 3000 }, // same day -> replaced by latest stars
    ];

    expect(
      extractRecentTrajectoryStars(existing, "2026-12-18", 3250),
    ).toEqual([1400, 1600, 1900, 2200, 2500, 2800, 3250]);

    expect(extractRecentTrajectoryStars(undefined, "2026-12-18", 420)).toEqual([
      420,
    ]);
    expect(extractRecentTrajectoryStars(existing, "2026-12-18", -1)).toEqual(
      [],
    );
  });
});
