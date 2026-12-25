import { describe, expect, test } from "vitest";
import {
  ME_RECENT_READ_PREVIEW_LIMIT,
  READ_HISTORY_PAGE_STEP,
  buildReadMarkerMap,
  classifyReadMarkerTimeBucket,
  collectReadMarkerLanguages,
  createReadMarker,
  filterReadMarkerItems,
  isRankEntryRead,
  mergeReadMarkerPair,
  projectBoardRankEntries,
  sortReadMarkersNewestFirst,
  type RankEntry,
  type ReadMarker,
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

describe("ReadMarker optional metadata creation and merging", () => {
  test("creates ReadMarkers with trimmed optional primaryLanguage and summary and omits blank metadata", () => {
    const rich = createReadMarker(
      "astral-sh/uv",
      "2026-12-23T08:00:00.000Z",
      {
        primaryLanguage: "  Rust  ",
        summary: "  极速 Python 包管理器  ",
      },
    );
    expect(rich).toEqual({
      slug: "astral-sh/uv",
      lastReadAt: "2026-12-23T08:00:00.000Z",
      primaryLanguage: "Rust",
      summary: "极速 Python 包管理器",
    });

    const minimal = createReadMarker(
      "owner/minimal",
      "2026-12-23T08:00:00.000Z",
      {
        primaryLanguage: "   ",
        summary: null,
      },
    );
    expect(minimal).toEqual({
      slug: "owner/minimal",
      lastReadAt: "2026-12-23T08:00:00.000Z",
    });
  });

  test("preserves optional primaryLanguage and summary when buildReadMarkerMap merges legacy and enriched markers", () => {
    const markers: readonly ReadMarker[] = [
      {
        slug: "Astral-Sh/uv",
        lastReadAt: "2026-12-20T08:00:00.000Z",
        primaryLanguage: "Rust",
        summary: "极速 Python 包管理器",
      },
      {
        slug: "astral-sh/uv",
        lastReadAt: "2026-12-23T08:00:00.000Z",
      },
      {
        slug: "vercel/next.js",
        lastReadAt: "2026-12-23T09:00:00.000Z",
        primaryLanguage: "TypeScript",
        summary: "最新全栈 React 框架",
      },
      {
        slug: "vercel/next.js",
        lastReadAt: "2026-12-21T09:00:00.000Z",
        primaryLanguage: "JavaScript",
        summary: "旧版简介",
      },
    ];

    const byDocId = buildReadMarkerMap(markers);

    expect(byDocId.get("astral-sh__uv")).toEqual({
      slug: "astral-sh/uv",
      lastReadAt: "2026-12-23T08:00:00.000Z",
      primaryLanguage: "Rust",
      summary: "极速 Python 包管理器",
    });
    expect(byDocId.get("vercel__next.js")).toEqual({
      slug: "vercel/next.js",
      lastReadAt: "2026-12-23T09:00:00.000Z",
      primaryLanguage: "TypeScript",
      summary: "最新全栈 React 框架",
    });

    // mergeReadMarkerPair keeps newer timestamp while backfilling metadata from older marker
    expect(
      mergeReadMarkerPair(
        {
          slug: "astral-sh/uv",
          lastReadAt: "2026-12-23T08:00:00.000Z",
        },
        {
          slug: "astral-sh/uv",
          lastReadAt: "2026-12-20T08:00:00.000Z",
          primaryLanguage: "Rust",
          summary: "极速 Python 包管理器",
        },
      ),
    ).toEqual({
      slug: "astral-sh/uv",
      lastReadAt: "2026-12-23T08:00:00.000Z",
      primaryLanguage: "Rust",
      summary: "极速 Python 包管理器",
    });
  });
});

describe("Read history preview constants, time buckets, filtering, and language facets", () => {
  test("exports expected preview and pagination constants", () => {
    expect(ME_RECENT_READ_PREVIEW_LIMIT).toBe(5);
    expect(READ_HISTORY_PAGE_STEP).toBe(30);
  });

  test("classifyReadMarkerTimeBucket aligns UTC+8 calendar days with the 7-day resurface boundary", () => {
    // 2026-12-25 18:00:00 UTC+8 === 2026-12-25T10:00:00.000Z
    const ref = new Date("2026-12-25T10:00:00.000Z");

    // Today in UTC+8 (2026-12-25 00:05 UTC+8 === 2026-12-24T16:05:00.000Z)
    expect(classifyReadMarkerTimeBucket("2026-12-24T16:05:00.000Z", ref)).toBe(
      "today",
    );
    // Slight future clock skew stays in today
    expect(classifyReadMarkerTimeBucket("2026-12-25T10:05:00.000Z", ref)).toBe(
      "today",
    );

    // Yesterday in UTC+8 (2026-12-24 23:55 UTC+8 === 2026-12-24T15:55:00.000Z)
    expect(classifyReadMarkerTimeBucket("2026-12-24T15:55:00.000Z", ref)).toBe(
      "yesterday",
    );

    // Exactly 7 * 24h ago (<= 7 days): still within7Days
    expect(classifyReadMarkerTimeBucket("2026-12-18T10:00:00.000Z", ref)).toBe(
      "within7Days",
    );

    // 7 * 24h + 1ms ago (> 7 days): olderThan7Days (matches isRankEntryRead wake-up)
    expect(classifyReadMarkerTimeBucket("2026-12-18T09:59:59.999Z", ref)).toBe(
      "olderThan7Days",
    );

    // Invalid timestamp falls back safely
    expect(classifyReadMarkerTimeBucket("invalid-date", ref)).toBe(
      "olderThan7Days",
    );
  });

  test("filterReadMarkerItems supports multi-token keyword and case-insensitive language filters", () => {
    const items = [
      {
        slug: "astral-sh/uv" as const,
        primaryLanguage: "Rust",
        summary: "极速 Python 包管理器",
      },
      {
        slug: "vercel/next.js" as const,
        primaryLanguage: "TypeScript",
        summary: "全栈 React Web 框架",
      },
      {
        slug: "openai/codex" as const,
        primaryLanguage: "Rust",
        summary: "轻量级命令行终端工具",
      },
      {
        slug: "docs/awesome-list" as const,
        primaryLanguage: "",
        summary: "精选开源清单",
      },
    ];

    expect(filterReadMarkerItems(items, {})).toHaveLength(4);
    expect(
      filterReadMarkerItems(items, { primaryLanguage: "all" }),
    ).toHaveLength(4);
    expect(
      filterReadMarkerItems(items, { primaryLanguage: "rust" }).map(
        (i) => i.slug,
      ),
    ).toEqual(["astral-sh/uv", "openai/codex"]);
    expect(
      filterReadMarkerItems(items, {
        primaryLanguage: "Rust",
        keyword: "python 极速",
      }).map((i) => i.slug),
    ).toEqual(["astral-sh/uv"]);
    expect(
      filterReadMarkerItems(items, { keyword: "vercel react" }).map(
        (i) => i.slug,
      ),
    ).toEqual(["vercel/next.js"]);
  });

  test("collectReadMarkerLanguages aggregates primary languages sorted by count desc then name asc", () => {
    const facets = collectReadMarkerLanguages([
      { primaryLanguage: "Rust" },
      { primaryLanguage: "TypeScript" },
      { primaryLanguage: "rust" },
      { primaryLanguage: "Go" },
      { primaryLanguage: "  " },
      { primaryLanguage: null },
      { primaryLanguage: "TypeScript" },
      { primaryLanguage: "Python" },
    ]);

    expect(facets).toEqual([
      { language: "Rust", count: 2 },
      { language: "TypeScript", count: 2 },
      { language: "Go", count: 1 },
      { language: "Python", count: 1 },
    ]);
  });
});
