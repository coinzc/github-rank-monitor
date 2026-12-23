import { describe, expect, test } from "vitest";
import {
  filterRankEntries,
  getBaselineDateRange,
  toUtc8DateKey,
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
