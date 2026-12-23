import { describe, expect, test } from "vitest";
import {
  NEWBORN_REPOSITORY_MAX_AGE_DAYS,
  computeRepositoryAgeDays,
  filterRankEntries,
  getBaselineDateRange,
  isNewbornRepository,
  sanitizeHomepageUrl,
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

describe("Repository age and newborn classification", () => {
  test("computes integer age in days relative to a reference timestamp, clamping sub-24h Repositories to 1 day", () => {
    const referenceTime = new Date("2026-12-18T17:00:00.000Z"); // 2026-12-19 01:00 UTC+8

    // Created at exact reference instant -> clamped to 1 day
    expect(
      computeRepositoryAgeDays("2026-12-18T17:00:00.000Z", referenceTime),
    ).toBe(1);
    // Created 2 hours earlier across UTC+8 midnight (2026-12-18 23:00 UTC+8) -> clamped to 1 day
    expect(
      computeRepositoryAgeDays("2026-12-18T15:00:00.000Z", referenceTime),
    ).toBe(1);
    // Created 23h59m earlier -> clamped to 1 day
    expect(
      computeRepositoryAgeDays("2026-12-17T17:01:00.000Z", referenceTime),
    ).toBe(1);
    // Created 24h earlier -> 1 day
    expect(
      computeRepositoryAgeDays("2026-12-17T17:00:00.000Z", referenceTime),
    ).toBe(1);
    // Created 48h earlier -> 2 days
    expect(
      computeRepositoryAgeDays("2026-12-16T17:00:00.000Z", referenceTime),
    ).toBe(2);
    // Created 30 days and 12 hours earlier -> 30 days
    expect(
      computeRepositoryAgeDays("2026-11-18T05:00:00.000Z", referenceTime),
    ).toBe(30);
    // Accepts ISO string referenceTime too
    expect(
      computeRepositoryAgeDays(
        "2026-11-17T17:00:00.000Z",
        "2026-12-18T17:00:00.000Z",
      ),
    ).toBe(31);
  });

  test("returns null for missing, blank, invalid, or future-skewed timestamps", () => {
    const referenceTime = new Date("2026-12-18T12:00:00.000Z");

    expect(computeRepositoryAgeDays(undefined, referenceTime)).toBeNull();
    expect(computeRepositoryAgeDays(null, referenceTime)).toBeNull();
    expect(computeRepositoryAgeDays("", referenceTime)).toBeNull();
    expect(computeRepositoryAgeDays("   ", referenceTime)).toBeNull();
    expect(computeRepositoryAgeDays("not-a-date", referenceTime)).toBeNull();
    expect(
      computeRepositoryAgeDays("2026-12-18T12:00:01.000Z", referenceTime),
    ).toBeNull();
    expect(
      computeRepositoryAgeDays("2026-12-18T00:00:00.000Z", "invalid-ref"),
    ).toBeNull();
  });

  test("identifies newborn Repositories within the 30-day threshold and excludes older or invalid timestamps", () => {
    const referenceTime = new Date("2026-12-18T12:00:00.000Z");

    expect(NEWBORN_REPOSITORY_MAX_AGE_DAYS).toBe(30);
    expect(
      isNewbornRepository("2026-12-18T11:30:00.000Z", referenceTime),
    ).toBe(true);
    expect(
      isNewbornRepository("2026-11-18T12:00:00.000Z", referenceTime),
    ).toBe(true);
    expect(
      isNewbornRepository("2026-11-17T12:00:00.000Z", referenceTime),
    ).toBe(false);
    expect(isNewbornRepository(null, referenceTime)).toBe(false);
    expect(isNewbornRepository(undefined, referenceTime)).toBe(false);
    expect(
      isNewbornRepository("2026-12-19T00:00:00.000Z", referenceTime),
    ).toBe(false);
  });

  test("sanitizes optional HTTP/HTTPS homepage URLs and rejects unsafe or malformed strings", () => {
    expect(sanitizeHomepageUrl("  https://nextjs.org  ")).toBe(
      "https://nextjs.org",
    );
    expect(sanitizeHomepageUrl("http://example.com:8080/docs?v=1#top")).toBe(
      "http://example.com:8080/docs?v=1#top",
    );
    expect(sanitizeHomepageUrl("HTTPS://docs.astral.sh/ruff/")).toBe(
      "HTTPS://docs.astral.sh/ruff/",
    );
    expect(sanitizeHomepageUrl("")).toBeNull();
    expect(sanitizeHomepageUrl("   ")).toBeNull();
    expect(sanitizeHomepageUrl(null)).toBeNull();
    expect(sanitizeHomepageUrl(undefined)).toBeNull();
    expect(sanitizeHomepageUrl("nextjs.org")).toBeNull();
    expect(sanitizeHomepageUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeHomepageUrl("ftp://files.example.com")).toBeNull();
    expect(sanitizeHomepageUrl("https://")).toBeNull();
    expect(sanitizeHomepageUrl("https://example.com/with space")).toBeNull();
    expect(sanitizeHomepageUrl("https://user:pass@example.com")).toBeNull();
  });
});
