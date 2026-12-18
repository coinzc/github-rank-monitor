import { describe, expect, test } from "vitest";
import {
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
  test("omits unranked dates without synthetic interpolation and projects sparse points cleanly", () => {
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
      },
      {
        dateKey: "2026-12-15",
        dateLabel: "12-15",
        bestRank: 4,
        totalStars: 15000,
        xRatio: 0.5,
        rankYRatio: (4 - 1) / (10 - 1),
        starsYRatio: 0.5,
      },
      {
        dateKey: "2026-12-18",
        dateLabel: "12-18",
        bestRank: 1,
        totalStars: 20000,
        xRatio: 1,
        rankYRatio: 0,
        starsYRatio: 0,
      },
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
        },
      ],
      minStars: 8400,
      maxStars: 8400,
      bestRank: 3,
      worstRank: 3,
    });
  });
});
