import { describe, expect, test } from "vitest";
import {
  buildReadMarkerMap,
  computeObservatoryPulse,
  computeSurgeRatio,
  filterRankEntries,
  getBaselineDateRange,
  projectBoardRankEntries,
  resolveBoardFiltersForTarget,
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

describe("computeObservatoryPulse", () => {
  test("returns null for empty Snapshots and sums non-negative Period stars gained cleanly", () => {
    expect(
      computeObservatoryPulse([], {
        languageScope: "all",
        isColdStart: false,
      }),
    ).toBeNull();

    const entries: RankEntry[] = [
      makeRankEntry({
        rank: 1,
        slug: "org/alpha",
        primaryLanguage: "Python",
        starsGained: 1200,
      }),
      makeRankEntry({
        rank: 2,
        slug: "org/beta",
        primaryLanguage: "Python",
        starsGained: 350,
      }),
      makeRankEntry({
        rank: 3,
        slug: "org/gamma",
        primaryLanguage: "Python",
        starsGained: -15,
      }),
      makeRankEntry({
        rank: 4,
        slug: "org/delta",
        primaryLanguage: "Python",
        starsGained: Number.NaN,
      }),
    ];

    const singleLanguagePulse = computeObservatoryPulse(entries, {
      languageScope: "python",
      isColdStart: false,
    });

    expect(singleLanguagePulse).not.toBeNull();
    expect(singleLanguagePulse?.entryCount).toBe(4);
    expect(singleLanguagePulse?.totalStarsGained).toBe(1550);
    expect(singleLanguagePulse?.languageShares).toEqual([]);
  });

  test("computes Top-3 plus 其他 language dominance shares summing to 100% with tracked LanguageScope mapping on All-languages Boards", () => {
    // 7 entries:
    // - Python: 2 entries (total gain 900) -> tracked scope "python"
    // - C++: 2 entries (total gain 600, loses tie-break to Python) -> tracked scope "cpp"
    // - Jupyter Notebook: 1 entry (gain 500) -> tracked scope "jupyter-notebook", label "Jupyter"
    // - Zig: 1 entry (gain 100, untracked, rank 4th -> folded into 其他)
    // - null: 1 entry (missing language -> folded into 其他)
    // Shares for [2, 2, 1, 2] of 7:
    // exact = [28.571, 28.571, 14.286, 28.571] -> floors [28, 28, 14, 28] (sum 98), deficit = 2
    // largest remainders: Python (0.571), C++ (0.571), 其他 (0.571) -> non-other/earlier tie-break -> [29, 29, 14, 28] = 100
    const entries: RankEntry[] = [
      makeRankEntry({
        rank: 1,
        slug: "org/py-1",
        primaryLanguage: "Python",
        starsGained: 500,
      }),
      makeRankEntry({
        rank: 2,
        slug: "org/cpp-1",
        primaryLanguage: "C++",
        starsGained: 300,
      }),
      makeRankEntry({
        rank: 3,
        slug: "org/py-2",
        primaryLanguage: "python",
        starsGained: 400,
      }),
      makeRankEntry({
        rank: 4,
        slug: "org/cpp-2",
        primaryLanguage: "C++",
        starsGained: 300,
      }),
      makeRankEntry({
        rank: 5,
        slug: "org/nb-1",
        primaryLanguage: "Jupyter Notebook",
        starsGained: 500,
      }),
      makeRankEntry({
        rank: 6,
        slug: "org/zig-1",
        primaryLanguage: "Zig",
        starsGained: 100,
      }),
      makeRankEntry({
        rank: 7,
        slug: "org/none-1",
        primaryLanguage: null,
        starsGained: 50,
      }),
    ];

    const pulse = computeObservatoryPulse(entries, {
      languageScope: "all",
      isColdStart: false,
    });

    expect(pulse?.languageShares).toEqual([
      {
        key: "python",
        label: "Python",
        count: 2,
        sharePct: 29,
        languageScope: "python",
        isOther: false,
      },
      {
        key: "cpp",
        label: "C++",
        count: 2,
        sharePct: 29,
        languageScope: "cpp",
        isOther: false,
      },
      {
        key: "jupyter-notebook",
        label: "Jupyter",
        count: 1,
        sharePct: 14,
        languageScope: "jupyter-notebook",
        isOther: false,
      },
      {
        key: "__other__",
        label: "其他",
        count: 2,
        sharePct: 28,
        languageScope: null,
        isOther: true,
      },
    ]);
    expect(
      pulse?.languageShares.reduce((sum, share) => sum + share.sharePct, 0),
    ).toBe(100);

    // 3 equal distinct languages (including an untracked language) without remainder -> no 其他 pill, sums to 100%
    const threeWayPulse = computeObservatoryPulse(
      [
        makeRankEntry({
          rank: 1,
          slug: "org/cs",
          primaryLanguage: "C#",
          starsGained: 300,
        }),
        makeRankEntry({
          rank: 2,
          slug: "org/zig",
          primaryLanguage: "Zig",
          starsGained: 200,
        }),
        makeRankEntry({
          rank: 3,
          slug: "org/go",
          primaryLanguage: "Go",
          starsGained: 100,
        }),
      ],
      { languageScope: "all", isColdStart: false },
    );

    expect(threeWayPulse?.languageShares).toEqual([
      {
        key: "csharp",
        label: "C#",
        count: 1,
        sharePct: 34,
        languageScope: "csharp",
        isOther: false,
      },
      {
        key: "lang:zig",
        label: "Zig",
        count: 1,
        sharePct: 33,
        languageScope: null,
        isOther: false,
      },
      {
        key: "go",
        label: "Go",
        count: 1,
        sharePct: 33,
        languageScope: "go",
        isOther: false,
      },
    ]);
    expect(
      threeWayPulse?.languageShares.reduce(
        (sum, share) => sum + share.sharePct,
        0,
      ),
    ).toBe(100);
  });

  test("selects topGain, topClimber, and topSupernova beacons with deterministic tie-breaking and suppresses topClimber on cold start or flat boards", () => {
    const entries: RankEntry[] = [
      // Tied topGain (1500), worse native rank (3 vs 2) -> loses topGain tie-break
      // Also tied topClimber (+6), higher gain (1500 vs 400) -> wins topClimber tie-break!
      makeRankEntry({
        rank: 3,
        slug: "org/climber-winner",
        owner: "org",
        name: "climber-winner",
        totalStars: 50000,
        starsGained: 1500,
        rankDelta: 6,
        isNewEntry: false,
      }),
      // Tied topGain (1500), better native rank (2 vs 3) -> wins topGain tie-break!
      makeRankEntry({
        rank: 2,
        slug: "org/gain-winner",
        owner: "org",
        name: "gain-winner",
        totalStars: 80000,
        starsGained: 1500,
        rankDelta: 1,
        isNewEntry: false,
      }),
      // Tied topClimber (+6), lower gain (400 vs 1500) -> loses topClimber tie-break
      makeRankEntry({
        rank: 1,
        slug: "org/climber-loser",
        owner: "org",
        name: "climber-loser",
        totalStars: 20000,
        starsGained: 400,
        rankDelta: 6,
        isNewEntry: false,
      }),
      // Tied topSupernova (ratio = 0.50: 100 / 200), lower gain -> loses tie-break
      makeRankEntry({
        rank: 4,
        slug: "org/supernova-loser",
        owner: "org",
        name: "supernova-loser",
        totalStars: 300,
        starsGained: 100,
        rankDelta: null,
        isNewEntry: true,
      }),
      // Tied topSupernova (ratio = 0.50: 250 / 500), higher gain -> wins tie-break!
      makeRankEntry({
        rank: 6,
        slug: "org/supernova-winner",
        owner: "org",
        name: "supernova-winner",
        totalStars: 750,
        starsGained: 250,
        rankDelta: -2,
        isNewEntry: false,
      }),
    ];

    const regularPulse = computeObservatoryPulse(entries, {
      languageScope: "all",
      isColdStart: false,
    });

    expect(regularPulse?.topGain).toEqual({
      slug: "org/gain-winner",
      owner: "org",
      name: "gain-winner",
      rank: 2,
      starsGained: 1500,
    });
    expect(regularPulse?.topClimber).toEqual({
      slug: "org/climber-winner",
      owner: "org",
      name: "climber-winner",
      rank: 3,
      rankDelta: 6,
    });
    expect(regularPulse?.topSupernova).toEqual({
      slug: "org/supernova-winner",
      owner: "org",
      name: "supernova-winner",
      rank: 6,
      surgeRatio: 0.5,
      starsGained: 250,
    });

    // Cold-start Snapshot suppresses topClimber even if entries carry synthetic rankDelta
    const coldStartPulse = computeObservatoryPulse(entries, {
      languageScope: "all",
      isColdStart: true,
    });
    expect(coldStartPulse?.topClimber).toBeNull();
    expect(coldStartPulse?.topGain?.slug).toBe("org/gain-winner");
    expect(coldStartPulse?.topSupernova?.slug).toBe("org/supernova-winner");

    // Board with no positive rankDelta and zero starsGained omits all three beacons cleanly
    const flatZeroPulse = computeObservatoryPulse(
      [
        makeRankEntry({
          rank: 1,
          slug: "org/flat",
          totalStars: 500,
          starsGained: 0,
          rankDelta: 0,
          isNewEntry: false,
        }),
        makeRankEntry({
          rank: 2,
          slug: "org/new-zero",
          totalStars: 100,
          starsGained: 0,
          rankDelta: null,
          isNewEntry: true,
        }),
      ],
      { languageScope: "typescript", isColdStart: false },
    );
    expect(flatZeroPulse?.topGain).toBeNull();
    expect(flatZeroPulse?.topClimber).toBeNull();
    expect(flatZeroPulse?.topSupernova).toBeNull();
  });

  test("keeps synthetic 其他 key distinct from an untracked language named Other and resolves conflicting filters for beacon jumps", () => {
    const pulse = computeObservatoryPulse(
      [
        makeRankEntry({
          rank: 1,
          slug: "org/other-lang",
          primaryLanguage: "Other",
          starsGained: 200,
        }),
        makeRankEntry({
          rank: 2,
          slug: "org/no-lang",
          primaryLanguage: null,
          starsGained: 100,
        }),
      ],
      { languageScope: "all", isColdStart: false },
    );
    const keys = pulse?.languageShares.map((share) => share.key) ?? [];
    expect(keys).toEqual(["lang:other", "__other__"]);
    expect(new Set(keys).size).toBe(2);

    const referenceTime = new Date("2026-12-23T12:00:00.000Z");
    const markers = buildReadMarkerMap([
      { slug: "org/read-new", lastReadAt: "2026-12-22T12:00:00.000Z" },
    ]);

    // Entry is new AND read: only hideRead blocks it -> newOnly stays true
    expect(
      resolveBoardFiltersForTarget(
        makeRankEntry({ slug: "org/read-new", isNewEntry: true }),
        {
          newOnly: true,
          hideRead: true,
          readMarkersByDocId: markers,
          referenceTime,
        },
      ),
    ).toEqual({ newOnly: true, hideRead: false, changed: true });

    // Entry is old AND unread: only newOnly blocks it -> hideRead stays true
    expect(
      resolveBoardFiltersForTarget(
        makeRankEntry({ slug: "org/unread-old", isNewEntry: false }),
        {
          newOnly: true,
          hideRead: true,
          readMarkersByDocId: markers,
          referenceTime,
        },
      ),
    ).toEqual({ newOnly: false, hideRead: true, changed: true });
  });
});
