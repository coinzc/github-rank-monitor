import { describe, expect, test } from "vitest";
import {
  buildReadMarkerMap,
  computeSurgeRatio,
  filterRankEntries,
  getBaselineDateRange,
  projectBoardRankEntries,
  sortProjectedRankEntries,
  toUtc8DateKey,
  type ProjectedRankEntry,
  type RankEntry,
} from "../src/index";

function makeRankEntry(overrides: Partial<RankEntry> = {}): RankEntry {
  return {
    rank: 1,
    slug: "vercel/next.js",
    owner: "vercel",
    name: "next.js",
    primaryLanguage: "TypeScript",
    totalStars: 120000,
    starsGained: 500,
    description: "The React Framework",
    briefOneLine: null,
    rankDelta: 0,
    isNewEntry: false,
    consecutiveDays: 2,
    cumulativeAppearances: null,
    ...overrides,
  };
}

describe("UTC+8 calendar boundaries", () => {
  test("rolls calendar day at 16:00 UTC (00:00 UTC+8)", () => {
    expect(toUtc8DateKey(new Date("2026-12-18T15:59:59.000Z"))).toBe(
      "2026-12-18",
    );
    expect(toUtc8DateKey(new Date("2026-12-18T16:00:00.000Z"))).toBe(
      "2026-12-19",
    );
  });

  test("computes prior period baseline date ranges across week, month, and year boundaries", () => {
    expect(getBaselineDateRange("daily", "2026-01-01")).toEqual({
      startDateKey: "2025-12-31",
      endDateKey: "2025-12-31",
    });

    // 2026-12-18 is Friday (ISO week Mon Dec 14..Sun Dec 20) -> prior week Mon Dec 7..Sun Dec 13
    expect(getBaselineDateRange("weekly", "2026-12-18")).toEqual({
      startDateKey: "2026-12-07",
      endDateKey: "2026-12-13",
    });

    expect(getBaselineDateRange("monthly", "2026-01-15")).toEqual({
      startDateKey: "2025-12-01",
      endDateKey: "2025-12-31",
    });
  });
});

describe("filterRankEntries", () => {
  test("returns all Rank Entries when newOnly is false and only new entries when true", () => {
    const entries: RankEntry[] = [
      makeRankEntry({ rank: 1, slug: "a/old", isNewEntry: false }),
      makeRankEntry({ rank: 2, slug: "b/fresh", isNewEntry: true }),
      makeRankEntry({ rank: 3, slug: "c/fresh", isNewEntry: true }),
    ];

    expect(filterRankEntries(entries, { newOnly: false })).toHaveLength(3);
    expect(
      filterRankEntries(entries, { newOnly: true }).map((entry) => entry.slug),
    ).toEqual(["b/fresh", "c/fresh"]);
  });
});

describe("Board Tri-Lens surge ratio and sorting", () => {
  test("computes deterministic surge ratio with a 100-star prior baseline floor", () => {
    expect(
      computeSurgeRatio(
        makeRankEntry({ totalStars: 5100, starsGained: 100 }),
      ),
    ).toBeCloseTo(0.02, 10);

    // Prior stars (120 - 100 = 20) is below the 100-star floor -> divides by 100
    expect(
      computeSurgeRatio(
        makeRankEntry({ totalStars: 120, starsGained: 100 }),
      ),
    ).toBeCloseTo(1.0, 10);

    // Brand-new Repository where starsGained exceeds totalStars -> floored to 100, never Infinity/NaN
    expect(
      computeSurgeRatio(
        makeRankEntry({ totalStars: 40, starsGained: 50 }),
      ),
    ).toBeCloseTo(0.5, 10);

    // Zero or negative gains clamp cleanly to 0
    expect(
      computeSurgeRatio(makeRankEntry({ totalStars: 0, starsGained: 0 })),
    ).toBe(0);
    expect(
      computeSurgeRatio(makeRankEntry({ totalStars: 300, starsGained: -20 })),
    ).toBe(0);
  });

  test("sorts projected Rank Entries across official, starsGained, and surgeRatio lenses with deterministic tie-breakers", () => {
    const projected: ProjectedRankEntry[] = [
      // Official #2: higher gain than #1, huge star base -> low surge (1900 / 98100 ~= 0.0194)
      {
        entry: makeRankEntry({
          rank: 2,
          slug: "org/peak-gain",
          totalStars: 100000,
          starsGained: 1900,
        }),
        isRead: false,
      },
      // Official #1: lower gain than #2, moderate star base -> ratio = 750 / 10000 = 0.075
      {
        entry: makeRankEntry({
          rank: 1,
          slug: "org/native-leader",
          totalStars: 10750,
          starsGained: 750,
        }),
        isRead: false,
      },
      // Official #5: exact same surgeRatio (0.25) as #3, smaller starsGained (100 vs 200) -> loses tie-break 1
      {
        entry: makeRankEntry({
          rank: 5,
          slug: "org/tie-ratio-lower-gain",
          totalStars: 500,
          starsGained: 100,
        }),
        isRead: true,
      },
      // Official #3: exact same surgeRatio (0.25) as #5 & #4, higher starsGained (200) -> wins tie-break 1
      {
        entry: makeRankEntry({
          rank: 3,
          slug: "org/tie-ratio-higher-gain",
          totalStars: 1000,
          starsGained: 200,
        }),
        isRead: false,
      },
      // Official #4: exact same surgeRatio (0.25) and starsGained (200) as #3, worse native rank (4 vs 3) -> loses tie-break 2
      {
        entry: makeRankEntry({
          rank: 4,
          slug: "org/tie-ratio-same-gain-rank4",
          totalStars: 1000,
          starsGained: 200,
        }),
        isRead: false,
      },
      // Official #6: tiny prior base (150 - 140 = 10 -> floored to 100) -> surge = 140 / 100 = 1.40 (highest surge)
      {
        entry: makeRankEntry({
          rank: 6,
          slug: "org/supernova-breakout",
          totalStars: 150,
          starsGained: 140,
        }),
        isRead: false,
      },
    ];
    const originalOrder = projected.map(
      (projectedEntry) => projectedEntry.entry.slug,
    );

    // Official order: ascending native rank 1..6
    expect(
      sortProjectedRankEntries(projected, "official").map(
        (projectedEntry) => projectedEntry.entry.slug,
      ),
    ).toEqual([
      "org/native-leader",
      "org/peak-gain",
      "org/tie-ratio-higher-gain",
      "org/tie-ratio-same-gain-rank4",
      "org/tie-ratio-lower-gain",
      "org/supernova-breakout",
    ]);

    // Stars gained lens: descending starsGained, tie-break ascending native rank
    expect(
      sortProjectedRankEntries(projected, "starsGained").map(
        (projectedEntry) => projectedEntry.entry.slug,
      ),
    ).toEqual([
      "org/peak-gain", // 1900
      "org/native-leader", // 750
      "org/tie-ratio-higher-gain", // 200, rank 3
      "org/tie-ratio-same-gain-rank4", // 200, rank 4
      "org/supernova-breakout", // 140
      "org/tie-ratio-lower-gain", // 100
    ]);

    // Surge ratio lens: descending surge ratio, tie-break descending starsGained, then ascending native rank
    expect(
      sortProjectedRankEntries(projected, "surgeRatio").map(
        (projectedEntry) => projectedEntry.entry.slug,
      ),
    ).toEqual([
      "org/supernova-breakout", // 1.40
      "org/tie-ratio-higher-gain", // 0.25, gain 200, rank 3
      "org/tie-ratio-same-gain-rank4", // 0.25, gain 200, rank 4
      "org/tie-ratio-lower-gain", // 0.25, gain 100, rank 5
      "org/native-leader", // 0.075
      "org/peak-gain", // ~0.0194
    ]);

    // Must not mutate input array
    expect(
      projected.map((projectedEntry) => projectedEntry.entry.slug),
    ).toEqual(originalOrder);
  });

  test("normalizes non-finite and negative starsGained consistently when sorting and breaking ties", () => {
    const projected: ProjectedRankEntry[] = [
      {
        entry: makeRankEntry({
          rank: 3,
          slug: "org/negative-gain",
          totalStars: 500,
          starsGained: -10,
        }),
        isRead: false,
      },
      {
        entry: makeRankEntry({
          rank: 1,
          slug: "org/nan-gain",
          totalStars: 500,
          starsGained: Number.NaN,
        }),
        isRead: false,
      },
      {
        entry: makeRankEntry({
          rank: 2,
          slug: "org/zero-gain",
          totalStars: 500,
          starsGained: 0,
        }),
        isRead: false,
      },
    ];

    expect(
      sortProjectedRankEntries(projected, "starsGained").map(
        (projectedEntry) => projectedEntry.entry.slug,
      ),
    ).toEqual(["org/nan-gain", "org/zero-gain", "org/negative-gain"]);

    expect(
      sortProjectedRankEntries(projected, "surgeRatio").map(
        (projectedEntry) => projectedEntry.entry.slug,
      ),
    ).toEqual(["org/nan-gain", "org/zero-gain", "org/negative-gain"]);
  });

  test("composes Tri-Lens sorting cleanly with newOnly and hideRead filters in projectBoardRankEntries", () => {
    const referenceTime = new Date("2026-12-23T12:00:00.000Z");
    const markers = buildReadMarkerMap([
      { slug: "org/read-peak", lastReadAt: "2026-12-22T12:00:00.000Z" },
      { slug: "org/resurfaced-surge", lastReadAt: "2026-12-01T12:00:00.000Z" },
    ]);

    const entries: RankEntry[] = [
      makeRankEntry({
        rank: 1,
        slug: "org/native-old",
        isNewEntry: false,
        totalStars: 50000,
        starsGained: 600,
      }),
      makeRankEntry({
        rank: 2,
        slug: "org/read-peak",
        isNewEntry: true,
        totalStars: 12000,
        starsGained: 2400, // surge = 2400 / 9600 = 0.25
      }),
      makeRankEntry({
        rank: 3,
        slug: "org/unread-new-mid",
        isNewEntry: true,
        totalStars: 5000,
        starsGained: 900, // surge = 900 / 4100 ~= 0.2195
      }),
      makeRankEntry({
        rank: 4,
        slug: "org/resurfaced-surge",
        isNewEntry: true,
        totalStars: 260,
        starsGained: 200, // prior = 60 -> floor 100, surge = 2.0
      }),
    ];

    // starsGained + newOnly (keep read entries visible with isRead flag)
    const newByGain = projectBoardRankEntries(entries, {
      newOnly: true,
      hideRead: false,
      sortMode: "starsGained",
      readMarkersByDocId: markers,
      referenceTime,
    });
    expect(
      newByGain.map((projectedEntry) => ({
        slug: projectedEntry.entry.slug,
        isRead: projectedEntry.isRead,
      })),
    ).toEqual([
      { slug: "org/read-peak", isRead: true },
      { slug: "org/unread-new-mid", isRead: false },
      { slug: "org/resurfaced-surge", isRead: false },
    ]);

    // surgeRatio + newOnly + hideRead (read-peak hidden, >7-day resurfaced-surge surfaces first)
    const unreadNewBySurge = projectBoardRankEntries(entries, {
      newOnly: true,
      hideRead: true,
      sortMode: "surgeRatio",
      readMarkersByDocId: markers,
      referenceTime,
    });
    expect(
      unreadNewBySurge.map((projectedEntry) => projectedEntry.entry.slug),
    ).toEqual(["org/resurfaced-surge", "org/unread-new-mid"]);

    // Omitting sortMode defaults to official native rank order
    const defaultOrder = projectBoardRankEntries(entries, {
      newOnly: false,
      hideRead: true,
      readMarkersByDocId: markers,
      referenceTime,
    });
    expect(
      defaultOrder.map((projectedEntry) => projectedEntry.entry.slug),
    ).toEqual([
      "org/native-old",
      "org/unread-new-mid",
      "org/resurfaced-surge",
    ]);
  });
});
