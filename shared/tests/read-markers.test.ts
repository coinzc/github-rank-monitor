import { describe, expect, test } from "vitest";
import {
  buildReadMarkerMap,
  isRankEntryRead,
  projectBoardRankEntries,
  sortReadMarkersNewestFirst,
  type RankEntry,
} from "../src/index";

function makeRankEntry(overrides: Partial<RankEntry> = {}): RankEntry {
  return {
    rank: 1,
    slug: "vercel/next.js",
    owner: "vercel",
    name: "next.js",
    primaryLanguage: "TypeScript",
    totalStars: 128000,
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

describe("ReadMarker deduplication and 7-day re-surface wake-up", () => {
  test("deduplicates Read Markers case-insensitively keeping the newest lastReadAt", () => {
    const markers = buildReadMarkerMap([
      { slug: "Vercel/Next.js", lastReadAt: "2026-12-10T08:00:00.000Z" },
      { slug: "vercel/next.js", lastReadAt: "2026-12-18T10:00:00.000Z" },
    ]);

    expect(markers.size).toBe(1);
    expect(
      isRankEntryRead(
        makeRankEntry({ slug: "vercel/next.js", isNewEntry: true }),
        markers,
        new Date("2026-12-18T12:00:00.000Z"),
      ),
    ).toBe(true);
  });

  test("keeps a Repository read at <= 7 days and re-surfaces it as unread when re-entering as a new entry after > 7 days", () => {
    const markers = buildReadMarkerMap([
      { slug: "astral-sh/ruff", lastReadAt: "2026-12-10T12:00:00.000Z" },
    ]);
    const newEntry = makeRankEntry({
      slug: "astral-sh/ruff",
      isNewEntry: true,
    });
    const continuingEntry = makeRankEntry({
      slug: "astral-sh/ruff",
      isNewEntry: false,
    });

    // Exactly 7 days later (<= 7 days): still read
    expect(
      isRankEntryRead(
        newEntry,
        markers,
        new Date("2026-12-17T12:00:00.000Z"),
      ),
    ).toBe(true);

    // 7 days + 1 millisecond later (> 7 days) as a new entry: wakes up as unread
    expect(
      isRankEntryRead(
        newEntry,
        markers,
        new Date("2026-12-17T12:00:00.001Z"),
      ),
    ).toBe(false);

    // > 7 days later while NOT a new entry (continuing streak): remains read
    expect(
      isRankEntryRead(
        continuingEntry,
        markers,
        new Date("2026-12-20T12:00:00.000Z"),
      ),
    ).toBe(true);
  });
});

describe("projectBoardRankEntries", () => {
  test("supports All, New only, Hide read, and combined filters with muted read state", () => {
    const referenceTime = new Date("2026-12-18T12:00:00.000Z");
    const markers = buildReadMarkerMap([
      { slug: "a/read-continuing", lastReadAt: "2026-12-17T12:00:00.000Z" },
      { slug: "b/read-new-recent", lastReadAt: "2026-12-14T12:00:00.000Z" },
      { slug: "c/read-new-resurfaced", lastReadAt: "2026-12-01T12:00:00.000Z" },
    ]);

    const entries: RankEntry[] = [
      makeRankEntry({ rank: 1, slug: "a/read-continuing", isNewEntry: false }),
      makeRankEntry({ rank: 2, slug: "b/read-new-recent", isNewEntry: true }),
      makeRankEntry({
        rank: 3,
        slug: "c/read-new-resurfaced",
        isNewEntry: true,
      }),
      makeRankEntry({ rank: 4, slug: "d/unread-continuing", isNewEntry: false }),
    ];

    // All (hideRead: false, newOnly: false): preserves all 4 with accurate muted isRead flags
    const allView = projectBoardRankEntries(entries, {
      newOnly: false,
      hideRead: false,
      readMarkersByDocId: markers,
      referenceTime,
    });
    expect(
      allView.map((projected) => ({
        slug: projected.entry.slug,
        isRead: projected.isRead,
      })),
    ).toEqual([
      { slug: "a/read-continuing", isRead: true },
      { slug: "b/read-new-recent", isRead: true },
      { slug: "c/read-new-resurfaced", isRead: false },
      { slug: "d/unread-continuing", isRead: false },
    ]);

    // New only (hideRead: false, newOnly: true)
    const newOnlyView = projectBoardRankEntries(entries, {
      newOnly: true,
      hideRead: false,
      readMarkersByDocId: markers,
      referenceTime,
    });
    expect(newOnlyView.map((p) => p.entry.slug)).toEqual([
      "b/read-new-recent",
      "c/read-new-resurfaced",
    ]);

    // Hide read (hideRead: true, newOnly: false)
    const hideReadView = projectBoardRankEntries(entries, {
      newOnly: false,
      hideRead: true,
      readMarkersByDocId: markers,
      referenceTime,
    });
    expect(hideReadView.map((p) => p.entry.slug)).toEqual([
      "c/read-new-resurfaced",
      "d/unread-continuing",
    ]);

    // Combined: New only + Hide read -> only the >7-day resurfaced new entry remains
    const combinedView = projectBoardRankEntries(entries, {
      newOnly: true,
      hideRead: true,
      readMarkersByDocId: markers,
      referenceTime,
    });
    expect(combinedView.map((p) => p.entry.slug)).toEqual([
      "c/read-new-resurfaced",
    ]);
  });
});

describe("sortReadMarkersNewestFirst", () => {
  test("sorts Read Markers newest lastReadAt first with deterministic slug tie-breaking without mutating input", () => {
    const input = [
      { slug: "org/older", lastReadAt: "2026-12-16T08:00:00.000Z" },
      { slug: "org/zebra", lastReadAt: "2026-12-18T10:00:00.000Z" },
      { slug: "org/alpha", lastReadAt: "2026-12-18T10:00:00.000Z" },
    ] as const;
    const snapshot = [...input];
    const sorted = sortReadMarkersNewestFirst(input);

    expect(sorted.map((marker) => marker.slug)).toEqual([
      "org/alpha",
      "org/zebra",
      "org/older",
    ]);
    expect(input).toEqual(snapshot);
  });
});
