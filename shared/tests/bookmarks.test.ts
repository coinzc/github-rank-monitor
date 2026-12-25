import { describe, expect, test } from "vitest";
import {
  BOOKMARK_SHELVES,
  BOOKMARK_SHELF_DEFINITIONS,
  BOOKMARK_SORT_MODES,
  BOOKMARK_SORT_MODE_DEFINITIONS,
  DEFAULT_BOOKMARK_SHELF,
  createBookmarkFromRankEntry,
  createBookmarkFromRepository,
  filterBookmarks,
  filterBookmarksByShelfAndKeyword,
  formatGrowthPercentage,
  getBookmarkShelfDefinition,
  isBookmarkShelf,
  isBookmarkSortMode,
  isRepositoryCurrentlyRanked,
  mergeBookmarksWithRepositories,
  normalizeBookmarkShelf,
  repositoryDocId,
  sortEnrichedBookmarks,
  summarizeBookmarkPortfolio,
  type Bookmark,
  type BookmarkShelf,
  type BookmarkSortMode,
  type RankEntry,
  type Repository,
} from "../src/index";

function makeBookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return {
    slug: "vercel/next.js",
    owner: "vercel",
    name: "next.js",
    primaryLanguage: "TypeScript",
    totalStars: 120000,
    description: "The React Framework",
    briefOneLine: "全栈 React 应用开发框架",
    technologyTags: ["React", "SSR"],
    bookmarkedAt: "2026-12-18T08:00:00.000Z",
    ...overrides,
  };
}

function makeRepository(overrides: Partial<Repository> = {}): Repository {
  return {
    slug: "vercel/next.js",
    owner: "vercel",
    name: "next.js",
    url: "https://github.com/vercel/next.js",
    description: "The React Framework",
    primaryLanguage: "TypeScript",
    totalStars: 128500,
    forks: 27000,
    license: "MIT",
    topics: ["react"],
    brief: {
      oneLinePositioning: "面向生产环境的 React 全栈框架",
      coreHighlights: ["服务端渲染", "零配置路由"],
      typicalUseCases: ["Web 应用开发"],
      technologyTags: ["React", "Next.js", "TypeScript"],
      generatedAt: "2026-12-18T12:00:00.000Z",
    },
    latestRankedAt: "2026-12-18T12:00:00.000Z",
    updatedAt: "2026-12-18T12:00:00.000Z",
    ...overrides,
  };
}

describe("isRepositoryCurrentlyRanked", () => {
  test("returns true when repository latestRankedAt is at or after the latest sync cycle timestamp", () => {
    expect(
      isRepositoryCurrentlyRanked(
        "2026-12-18T12:00:00.000Z",
        "2026-12-18T12:00:00.000Z",
      ),
    ).toBe(true);
    expect(
      isRepositoryCurrentlyRanked(
        "2026-12-18T10:00:00.000Z",
        "2026-12-18T12:00:00.000Z",
      ),
    ).toBe(false);
    expect(
      isRepositoryCurrentlyRanked(undefined, "2026-12-18T12:00:00.000Z"),
    ).toBe(false);
    expect(
      isRepositoryCurrentlyRanked("2026-12-18T12:00:00.000Z", null),
    ).toBe(false);
  });
});

describe("mergeBookmarksWithRepositories", () => {
  test("sorts Bookmarks in reverse chronological order, refreshes repository stats/Brief, and marks currently ranked Bookmarks", () => {
    const older = makeBookmark({
      slug: "vercel/next.js",
      bookmarkedAt: "2026-12-17T08:00:00.000Z",
    });
    const newer = makeBookmark({
      slug: "astral-sh/ruff",
      owner: "astral-sh",
      name: "ruff",
      primaryLanguage: "Rust",
      totalStars: 30000,
      description: "Fast Python linter",
      briefOneLine: null,
      technologyTags: [],
      bookmarkedAt: "2026-12-18T10:00:00.000Z",
    });

    const repositories = new Map<string, Repository>([
      [repositoryDocId("vercel/next.js"), makeRepository()],
      [
        repositoryDocId("astral-sh/ruff"),
        makeRepository({
          slug: "astral-sh/ruff",
          owner: "astral-sh",
          name: "ruff",
          primaryLanguage: "Rust",
          totalStars: 34200,
          description: "An extremely fast Python linter",
          brief: null,
          latestRankedAt: "2026-12-17T10:00:00.000Z",
        }),
      ],
    ]);

    const merged = mergeBookmarksWithRepositories(
      [older, newer],
      repositories,
      "2026-12-18T12:00:00.000Z",
    );

    expect(merged.map((entry) => entry.slug)).toEqual([
      "astral-sh/ruff",
      "vercel/next.js",
    ]);
    expect(merged[0]).toMatchObject({
      slug: "astral-sh/ruff",
      totalStars: 34200,
      briefOneLine: null,
      isCurrentlyRanked: false,
    });
    expect(merged[1]).toMatchObject({
      slug: "vercel/next.js",
      totalStars: 128500,
      briefOneLine: "面向生产环境的 React 全栈框架",
      technologyTags: ["React", "Next.js", "TypeScript"],
      isCurrentlyRanked: true,
    });
  });

  test("captures initialStars on new Bookmarks and falls back to saved totalStars on legacy Bookmarks", () => {
    const freshlyBookmarked = createBookmarkFromRepository(
      makeRepository({
        slug: "astral-sh/uv",
        owner: "astral-sh",
        name: "uv",
        totalStars: 2000,
      }),
      "2026-12-18T10:00:00.000Z",
    );
    expect(freshlyBookmarked.initialStars).toBe(2000);

    const legacyBookmark = makeBookmark({
      slug: "vercel/next.js",
      totalStars: 120000,
      bookmarkedAt: "2026-12-17T08:00:00.000Z",
    });
    expect(legacyBookmark.initialStars).toBeUndefined();

    const repositories = new Map<string, Repository>([
      [
        repositoryDocId("astral-sh/uv"),
        makeRepository({
          slug: "astral-sh/uv",
          owner: "astral-sh",
          name: "uv",
          totalStars: 5700,
          latestRankedAt: "2026-12-20T12:00:00.000Z",
        }),
      ],
      [
        repositoryDocId("vercel/next.js"),
        makeRepository({
          slug: "vercel/next.js",
          totalStars: 126000,
          latestRankedAt: "2026-12-19T12:00:00.000Z",
        }),
      ],
    ]);

    const merged = mergeBookmarksWithRepositories(
      [legacyBookmark, freshlyBookmarked],
      repositories,
      "2026-12-20T12:00:00.000Z",
    );

    expect(merged[0]).toMatchObject({
      slug: "astral-sh/uv",
      totalStars: 5700,
      initialStars: 2000,
      starsDeltaSinceBookmark: 3700,
      starsGrowthPct: 185,
      latestRankedAt: "2026-12-20T12:00:00.000Z",
      isCurrentlyRanked: true,
    });
    expect(merged[1]).toMatchObject({
      slug: "vercel/next.js",
      totalStars: 126000,
      initialStars: 120000,
      starsDeltaSinceBookmark: 6000,
      starsGrowthPct: 5,
      latestRankedAt: "2026-12-19T12:00:00.000Z",
      isCurrentlyRanked: false,
    });
  });

  test("clamps negative star dips to zero, handles zero initialStars without dividing by zero, and handles missing repositories", () => {
    const dipped = makeBookmark({
      slug: "owner/dipped",
      owner: "owner",
      name: "dipped",
      totalStars: 5000,
      initialStars: 5200,
      bookmarkedAt: "2026-12-18T11:00:00.000Z",
    });
    const zeroBaseline = makeBookmark({
      slug: "owner/brand-new",
      owner: "owner",
      name: "brand-new",
      totalStars: 300,
      initialStars: 0,
      bookmarkedAt: "2026-12-18T10:00:00.000Z",
    });
    const uncached = makeBookmark({
      slug: "owner/missing-repo",
      owner: "owner",
      name: "missing-repo",
      totalStars: 800,
      initialStars: 600,
      bookmarkedAt: "2026-12-18T09:00:00.000Z",
    });

    const repositories = new Map<string, Repository>([
      [
        repositoryDocId("owner/dipped"),
        makeRepository({
          slug: "owner/dipped",
          owner: "owner",
          name: "dipped",
          totalStars: 5150,
          latestRankedAt: undefined,
        }),
      ],
      [
        repositoryDocId("owner/brand-new"),
        makeRepository({
          slug: "owner/brand-new",
          owner: "owner",
          name: "brand-new",
          totalStars: 420,
          latestRankedAt: "not-a-timestamp",
        }),
      ],
    ]);

    const merged = mergeBookmarksWithRepositories(
      [dipped, zeroBaseline, uncached],
      repositories,
      "2026-12-20T12:00:00.000Z",
    );

    expect(merged[0]).toMatchObject({
      slug: "owner/dipped",
      totalStars: 5150,
      initialStars: 5200,
      starsDeltaSinceBookmark: 0,
      starsGrowthPct: 0,
      latestRankedAt: null,
      isCurrentlyRanked: false,
    });
    expect(merged[1]).toMatchObject({
      slug: "owner/brand-new",
      totalStars: 420,
      initialStars: 0,
      starsDeltaSinceBookmark: 420,
      starsGrowthPct: null,
      latestRankedAt: null,
      isCurrentlyRanked: false,
    });
    expect(merged[2]).toMatchObject({
      slug: "owner/missing-repo",
      totalStars: 800,
      initialStars: 600,
      starsDeltaSinceBookmark: 200,
      starsGrowthPct: (200 / 600) * 100,
      latestRankedAt: null,
      isCurrentlyRanked: false,
    });
  });

  test("replaces baseline when re-bookmarked later and falls back to totalStars when initialStars is invalid", () => {
    const earlierBookmark = makeBookmark({
      slug: "astral-sh/uv",
      owner: "astral-sh",
      name: "uv",
      totalStars: 2000,
      initialStars: 2000,
      bookmarkedAt: "2026-12-16T08:00:00.000Z",
    });
    const rebookmarked = createBookmarkFromRepository(
      makeRepository({
        slug: "astral-sh/uv",
        owner: "astral-sh",
        name: "uv",
        totalStars: 5000,
      }),
      "2026-12-19T08:00:00.000Z",
    );
    const corruptedBaseline = makeBookmark({
      slug: "owner/corrupted",
      owner: "owner",
      name: "corrupted",
      totalStars: 1000,
      initialStars: -50,
      bookmarkedAt: "2026-12-18T08:00:00.000Z",
    });

    const repositories = new Map<string, Repository>([
      [
        repositoryDocId("astral-sh/uv"),
        makeRepository({
          slug: "astral-sh/uv",
          owner: "astral-sh",
          name: "uv",
          totalStars: 5500,
          latestRankedAt: "2026-12-20T12:00:00.000Z",
        }),
      ],
      [
        repositoryDocId("owner/corrupted"),
        makeRepository({
          slug: "owner/corrupted",
          owner: "owner",
          name: "corrupted",
          totalStars: 1250,
          latestRankedAt: "2026-12-20T12:00:00.000Z",
        }),
      ],
    ]);

    const merged = mergeBookmarksWithRepositories(
      [earlierBookmark, rebookmarked, corruptedBaseline],
      repositories,
      "2026-12-20T12:00:00.000Z",
    );

    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({
      slug: "astral-sh/uv",
      bookmarkedAt: "2026-12-19T08:00:00.000Z",
      initialStars: 5000,
      totalStars: 5500,
      starsDeltaSinceBookmark: 500,
      starsGrowthPct: 10,
    });
    expect(merged[1]).toMatchObject({
      slug: "owner/corrupted",
      initialStars: 1000,
      totalStars: 1250,
      starsDeltaSinceBookmark: 250,
      starsGrowthPct: 25,
    });
  });

  test("assigns default watch shelf on new and legacy Bookmarks while preserving valid Tactical Shelves across enrichment", () => {
    expect(DEFAULT_BOOKMARK_SHELF).toBe("watch");
    expect(BOOKMARK_SHELVES).toEqual(["try", "in-use", "study", "watch"]);
    expect(BOOKMARK_SHELF_DEFINITIONS.map((d) => [d.shelf, d.iconName])).toEqual([
      ["try", "bolt"],
      ["in-use", "tool"],
      ["study", "book"],
      ["watch", "radar"],
    ]);
    for (const definition of BOOKMARK_SHELF_DEFINITIONS) {
      expect(definition.iconName).toMatch(/^[a-z0-9-]+$/);
      expect(definition.iconName).not.toMatch(/[\u2600-\u27BF\u{1F300}-\u{1FAFF}]/u);
    }
    expect(getBookmarkShelfDefinition("try")).toMatchObject({
      shelf: "try",
      iconName: "bolt",
      label: "待试用",
    });
    expect(isBookmarkShelf("in-use")).toBe(true);
    expect(isBookmarkShelf("custom-folder")).toBe(false);
    expect(normalizeBookmarkShelf("study")).toBe("study");
    expect(normalizeBookmarkShelf("unknown")).toBe("watch");
    expect(normalizeBookmarkShelf(undefined)).toBe("watch");

    const defaultNew = createBookmarkFromRepository(
      makeRepository({ slug: "astral-sh/uv", owner: "astral-sh", name: "uv" }),
      "2026-12-19T10:00:00.000Z",
    );
    expect(defaultNew.shelf).toBe("watch");

    const explicitTry = createBookmarkFromRepository(
      makeRepository({
        slug: "oven-sh/bun",
        owner: "oven-sh",
        name: "bun",
      }),
      "2026-12-19T09:00:00.000Z",
      "try",
    );
    expect(explicitTry.shelf).toBe("try");

    const legacyWithoutShelf = makeBookmark({
      slug: "vercel/next.js",
      bookmarkedAt: "2026-12-19T08:00:00.000Z",
    });
    const corruptedShelf = makeBookmark({
      slug: "owner/corrupted-shelf",
      owner: "owner",
      name: "corrupted-shelf",
      shelf: "free-text" as unknown as BookmarkShelf,
      bookmarkedAt: "2026-12-19T07:00:00.000Z",
    });
    const inUseSaved = makeBookmark({
      slug: "astral-sh/ruff",
      owner: "astral-sh",
      name: "ruff",
      shelf: "in-use",
      bookmarkedAt: "2026-12-19T06:00:00.000Z",
    });

    const repositories = new Map<string, Repository>([
      [
        repositoryDocId("astral-sh/ruff"),
        makeRepository({
          slug: "astral-sh/ruff",
          owner: "astral-sh",
          name: "ruff",
          totalStars: 40000,
        }),
      ],
    ]);

    const merged = mergeBookmarksWithRepositories(
      [defaultNew, explicitTry, legacyWithoutShelf, corruptedShelf, inUseSaved],
      repositories,
      "2026-12-20T12:00:00.000Z",
    );

    expect(merged.map((entry) => [entry.slug, entry.shelf])).toEqual([
      ["astral-sh/uv", "watch"],
      ["oven-sh/bun", "try"],
      ["vercel/next.js", "watch"],
      ["owner/corrupted-shelf", "watch"],
      ["astral-sh/ruff", "in-use"],
    ]);
  });

  test("derives cycle-verified topPlacementLabel from fresh activePlacements and clears stale, empty, or missing placements", () => {
    const watermark = "2026-12-23T12:00:00.000Z";
    const dailyAllBookmark = makeBookmark({
      slug: "astral-sh/uv",
      owner: "astral-sh",
      name: "uv",
      bookmarkedAt: "2026-12-22T10:00:00.000Z",
    });
    const weeklyPythonBookmark = makeBookmark({
      slug: "astral-sh/ruff",
      owner: "astral-sh",
      name: "ruff",
      bookmarkedAt: "2026-12-22T09:00:00.000Z",
    });
    const staleBookmark = makeBookmark({
      slug: "vercel/next.js",
      bookmarkedAt: "2026-12-22T08:00:00.000Z",
    });
    const offBoardClearedBookmark = makeBookmark({
      slug: "oven-sh/bun",
      owner: "oven-sh",
      name: "bun",
      bookmarkedAt: "2026-12-22T07:00:00.000Z",
    });
    const missingRepositoryBookmark = makeBookmark({
      slug: "owner/missing",
      owner: "owner",
      name: "missing",
      bookmarkedAt: "2026-12-22T06:00:00.000Z",
    });

    const repositories = new Map<string, Repository>([
      [
        repositoryDocId("astral-sh/uv"),
        makeRepository({
          slug: "astral-sh/uv",
          owner: "astral-sh",
          name: "uv",
          latestRankedAt: watermark,
          activePlacementsCapturedAt: watermark,
          activePlacements: [
            {
              boardKey: "weekly:python",
              period: "weekly",
              languageScope: "python",
              rank: 1,
            },
            {
              boardKey: "daily:all",
              period: "daily",
              languageScope: "all",
              rank: 4,
            },
          ],
        }),
      ],
      [
        repositoryDocId("astral-sh/ruff"),
        makeRepository({
          slug: "astral-sh/ruff",
          owner: "astral-sh",
          name: "ruff",
          latestRankedAt: undefined,
          activePlacementsCapturedAt: "2026-12-23T12:05:00.000Z",
          activePlacements: [
            {
              boardKey: "monthly:all",
              period: "monthly",
              languageScope: "all",
              rank: 1,
            },
            {
              boardKey: "weekly:python",
              period: "weekly",
              languageScope: "python",
              rank: 2,
            },
          ],
        }),
      ],
      [
        repositoryDocId("vercel/next.js"),
        makeRepository({
          slug: "vercel/next.js",
          latestRankedAt: "2026-12-23T00:00:00.000Z",
          activePlacementsCapturedAt: "2026-12-23T00:00:00.000Z",
          activePlacements: [
            {
              boardKey: "daily:all",
              period: "daily",
              languageScope: "all",
              rank: 1,
            },
          ],
        }),
      ],
      [
        repositoryDocId("oven-sh/bun"),
        makeRepository({
          slug: "oven-sh/bun",
          owner: "oven-sh",
          name: "bun",
          latestRankedAt: "2026-12-22T12:00:00.000Z",
          activePlacementsCapturedAt: watermark,
          activePlacements: [],
        }),
      ],
    ]);

    const merged = mergeBookmarksWithRepositories(
      [
        dailyAllBookmark,
        weeklyPythonBookmark,
        staleBookmark,
        offBoardClearedBookmark,
        missingRepositoryBookmark,
      ],
      repositories,
      watermark,
    );

    expect(
      merged.map((entry) => ({
        slug: entry.slug,
        isCurrentlyRanked: entry.isCurrentlyRanked,
        topPlacementLabel: entry.topPlacementLabel,
      })),
    ).toEqual([
      {
        slug: "astral-sh/uv",
        isCurrentlyRanked: true,
        topPlacementLabel: "日榜 #04",
      },
      {
        slug: "astral-sh/ruff",
        isCurrentlyRanked: true,
        topPlacementLabel: "Python 周榜 #02",
      },
      {
        slug: "vercel/next.js",
        isCurrentlyRanked: false,
        topPlacementLabel: "",
      },
      {
        slug: "oven-sh/bun",
        isCurrentlyRanked: false,
        topPlacementLabel: "",
      },
      {
        slug: "owner/missing",
        isCurrentlyRanked: false,
        topPlacementLabel: "",
      },
    ]);

    const withoutWatermark = mergeBookmarksWithRepositories(
      [dailyAllBookmark],
      repositories,
      null,
    );
    expect(withoutWatermark[0]).toMatchObject({
      isCurrentlyRanked: false,
      topPlacementLabel: "",
      topPlacementPeriod: null,
      topPlacementLanguageScope: null,
      isArchived: false,
    });
  });

  test("propagates isArchived, topPlacementPeriod/LanguageScope, and preserves RankEntry technologyTags on creation", () => {
    const watermark = "2026-12-23T12:00:00.000Z";
    const rankEntry: RankEntry = {
      rank: 2,
      slug: "astral-sh/ruff",
      owner: "astral-sh",
      name: "ruff",
      primaryLanguage: "Rust",
      totalStars: 34200,
      starsGained: 180,
      description: "Fast Python linter",
      briefOneLine: "极速 Python 代码检查工具",
      technologyTags: ["Python", "Rust", "Linter"],
      rankDelta: 1,
      isNewEntry: false,
      consecutiveDays: 3,
      cumulativeAppearances: null,
    };

    const created = createBookmarkFromRankEntry(
      rankEntry,
      "2026-12-23T10:00:00.000Z",
      "try",
    );
    expect(created.technologyTags).toEqual(["Python", "Rust", "Linter"]);
    expect(created.shelf).toBe("try");

    const archivedBookmark = makeBookmark({
      slug: "legacy/archived-lib",
      owner: "legacy",
      name: "archived-lib",
      bookmarkedAt: "2026-12-23T09:00:00.000Z",
    });

    const repositories = new Map<string, Repository>([
      [
        repositoryDocId("astral-sh/ruff"),
        makeRepository({
          slug: "astral-sh/ruff",
          owner: "astral-sh",
          name: "ruff",
          isArchived: false,
          latestRankedAt: watermark,
          activePlacementsCapturedAt: watermark,
          activePlacements: [
            {
              boardKey: "weekly:python",
              period: "weekly",
              languageScope: "python",
              rank: 2,
            },
          ],
        }),
      ],
      [
        repositoryDocId("legacy/archived-lib"),
        makeRepository({
          slug: "legacy/archived-lib",
          owner: "legacy",
          name: "archived-lib",
          isArchived: true,
          latestRankedAt: "2026-12-10T12:00:00.000Z",
        }),
      ],
    ]);

    const merged = mergeBookmarksWithRepositories(
      [created, archivedBookmark],
      repositories,
      watermark,
    );

    expect(merged[0]).toMatchObject({
      slug: "astral-sh/ruff",
      isArchived: false,
      isCurrentlyRanked: true,
      topPlacementLabel: "Python 周榜 #02",
      topPlacementPeriod: "weekly",
      topPlacementLanguageScope: "python",
    });
    expect(merged[1]).toMatchObject({
      slug: "legacy/archived-lib",
      isArchived: true,
      isCurrentlyRanked: false,
      topPlacementPeriod: null,
      topPlacementLanguageScope: null,
    });
  });
});

describe("filterBookmarks", () => {
  test("filters Bookmarks case-insensitively across owner/name, primaryLanguage, technologyTags, and Brief positioning", () => {
    const list = mergeBookmarksWithRepositories(
      [
        makeBookmark({
          slug: "vercel/next.js",
          primaryLanguage: "TypeScript",
          briefOneLine: "面向生产环境的 React 全栈框架",
          technologyTags: ["SSR", "Edge"],
          bookmarkedAt: "2026-12-18T10:00:00.000Z",
        }),
        makeBookmark({
          slug: "astral-sh/ruff",
          owner: "astral-sh",
          name: "ruff",
          primaryLanguage: "Rust",
          description: "An extremely fast Python linter",
          briefOneLine: "极速 Python 代码检查与格式化工具",
          technologyTags: ["Linter", "Python"],
          bookmarkedAt: "2026-12-18T09:00:00.000Z",
        }),
        makeBookmark({
          slug: "sindresorhus/awesome",
          owner: "sindresorhus",
          name: "awesome",
          primaryLanguage: null,
          description: "Curated awesome lists",
          briefOneLine: null,
          technologyTags: [],
          bookmarkedAt: "2026-12-18T08:00:00.000Z",
        }),
      ],
      new Map(),
      null,
    );

    expect(filterBookmarks(list, "   ")).toHaveLength(3);
    expect(filterBookmarks(list, "VERCEL/NEXT").map((b) => b.slug)).toEqual([
      "vercel/next.js",
    ]);
    expect(filterBookmarks(list, "rust").map((b) => b.slug)).toEqual([
      "astral-sh/ruff",
    ]);
    expect(filterBookmarks(list, "edge").map((b) => b.slug)).toEqual([
      "vercel/next.js",
    ]);
    expect(filterBookmarks(list, "格式化").map((b) => b.slug)).toEqual([
      "astral-sh/ruff",
    ]);
    expect(filterBookmarks(list, "curated").map((b) => b.slug)).toEqual([
      "sindresorhus/awesome",
    ]);
    expect(filterBookmarks(list, "rust 格式化").map((b) => b.slug)).toEqual([
      "astral-sh/ruff",
    ]);
    expect(filterBookmarks(list, "nonexistent-keyword")).toEqual([]);
  });
});

describe("filterBookmarksByShelfAndKeyword", () => {
  test("combines Tactical Shelf filtering with local keyword matching seamlessly", () => {
    const list = mergeBookmarksWithRepositories(
      [
        makeBookmark({
          slug: "astral-sh/uv",
          owner: "astral-sh",
          name: "uv",
          primaryLanguage: "Rust",
          briefOneLine: "极速 Python 包管理器",
          technologyTags: ["Python", "Rust"],
          shelf: "try",
          bookmarkedAt: "2026-12-18T11:00:00.000Z",
        }),
        makeBookmark({
          slug: "astral-sh/ruff",
          owner: "astral-sh",
          name: "ruff",
          primaryLanguage: "Rust",
          briefOneLine: "极速 Python 代码检查与格式化工具",
          technologyTags: ["Python", "Linter"],
          shelf: "in-use",
          bookmarkedAt: "2026-12-18T10:00:00.000Z",
        }),
        makeBookmark({
          slug: "vercel/next.js",
          primaryLanguage: "TypeScript",
          briefOneLine: "React 全栈应用框架",
          technologyTags: ["React"],
          shelf: "study",
          bookmarkedAt: "2026-12-18T09:00:00.000Z",
        }),
        makeBookmark({
          slug: "sindresorhus/awesome",
          owner: "sindresorhus",
          name: "awesome",
          primaryLanguage: null,
          description: "Curated awesome lists",
          briefOneLine: null,
          technologyTags: [],
          bookmarkedAt: "2026-12-18T08:00:00.000Z",
        }),
      ],
      new Map(),
      null,
    );

    expect(
      filterBookmarksByShelfAndKeyword(list, { shelf: "all", keyword: "" }).map(
        (entry) => entry.slug,
      ),
    ).toEqual([
      "astral-sh/uv",
      "astral-sh/ruff",
      "vercel/next.js",
      "sindresorhus/awesome",
    ]);

    expect(
      filterBookmarksByShelfAndKeyword(list, { shelf: "try", keyword: "" }).map(
        (entry) => entry.slug,
      ),
    ).toEqual(["astral-sh/uv"]);

    expect(
      filterBookmarksByShelfAndKeyword(list, {
        shelf: "watch",
        keyword: "",
      }).map((entry) => entry.slug),
    ).toEqual(["sindresorhus/awesome"]);

    expect(
      filterBookmarksByShelfAndKeyword(list, {
        shelf: "all",
        keyword: "rust python",
      }).map((entry) => entry.slug),
    ).toEqual(["astral-sh/uv", "astral-sh/ruff"]);

    expect(
      filterBookmarksByShelfAndKeyword(list, {
        shelf: "in-use",
        keyword: "rust python",
      }).map((entry) => entry.slug),
    ).toEqual(["astral-sh/ruff"]);

    expect(
      filterBookmarksByShelfAndKeyword(list, {
        shelf: "study",
        keyword: "rust",
      }),
    ).toEqual([]);
  });
});

describe("formatGrowthPercentage", () => {
  test("formats growth percentage edge cases cleanly without broken labels", () => {
    expect(formatGrowthPercentage(undefined)).toBe("");
    expect(formatGrowthPercentage(null)).toBe("");
    expect(formatGrowthPercentage(0)).toBe("");
    expect(formatGrowthPercentage(-12)).toBe("");
    expect(formatGrowthPercentage(Number.NaN)).toBe("");
    expect(formatGrowthPercentage(Number.POSITIVE_INFINITY)).toBe("");
    expect(formatGrowthPercentage(0.04)).toBe("<0.1%");
    expect(formatGrowthPercentage(0.099)).toBe("<0.1%");
    expect(formatGrowthPercentage(0.1)).toBe("+0.1%");
    expect(formatGrowthPercentage(3.44)).toBe("+3.4%");
    expect(formatGrowthPercentage(9.94)).toBe("+9.9%");
    expect(formatGrowthPercentage(9.95)).toBe("+10%");
    expect(formatGrowthPercentage(185)).toBe("+185%");
    expect(formatGrowthPercentage(1250.4)).toBe("+1,250%");
  });
});

describe("summarizeBookmarkPortfolio", () => {
  test("computes totalCount, rankedCount, totalWitnessedStarsDelta, and shelfCounts across empty and populated portfolios", () => {
    expect(summarizeBookmarkPortfolio([])).toEqual({
      totalCount: 0,
      rankedCount: 0,
      totalWitnessedStarsDelta: 0,
      shelfCounts: {
        watch: 0,
        try: 0,
        "in-use": 0,
        study: 0,
      },
    });

    const enriched = mergeBookmarksWithRepositories(
      [
        makeBookmark({
          slug: "astral-sh/uv",
          owner: "astral-sh",
          name: "uv",
          totalStars: 2000,
          initialStars: 2000,
          shelf: "try",
          bookmarkedAt: "2026-12-18T10:00:00.000Z",
        }),
        makeBookmark({
          slug: "vercel/next.js",
          totalStars: 120000,
          shelf: "in-use",
          bookmarkedAt: "2026-12-17T08:00:00.000Z",
        }),
        makeBookmark({
          slug: "owner/dipped",
          owner: "owner",
          name: "dipped",
          totalStars: 4000,
          initialStars: 4100,
          bookmarkedAt: "2026-12-16T08:00:00.000Z",
        }),
      ],
      new Map<string, Repository>([
        [
          repositoryDocId("astral-sh/uv"),
          makeRepository({
            slug: "astral-sh/uv",
            owner: "astral-sh",
            name: "uv",
            totalStars: 5800,
            latestRankedAt: "2026-12-20T12:00:00.000Z",
          }),
        ],
        [
          repositoryDocId("vercel/next.js"),
          makeRepository({
            slug: "vercel/next.js",
            totalStars: 121500,
            latestRankedAt: "2026-12-19T12:00:00.000Z",
          }),
        ],
        [
          repositoryDocId("owner/dipped"),
          makeRepository({
            slug: "owner/dipped",
            owner: "owner",
            name: "dipped",
            totalStars: 4050,
            latestRankedAt: "2026-12-20T12:00:00.000Z",
          }),
        ],
      ]),
      "2026-12-20T12:00:00.000Z",
    );

    expect(summarizeBookmarkPortfolio(enriched)).toEqual({
      totalCount: 3,
      rankedCount: 2,
      totalWitnessedStarsDelta: 5300,
      shelfCounts: {
        watch: 1,
        try: 1,
        "in-use": 1,
        study: 0,
      },
    });
  });
});

describe("sortEnrichedBookmarks", () => {
  test("sorts Bookmarks deterministically by delta, recent, and total stars with stable tie-breaking", () => {
    expect(BOOKMARK_SORT_MODES).toEqual(["delta", "recent", "stars"]);
    expect(BOOKMARK_SORT_MODE_DEFINITIONS.map((d) => [d.mode, d.label])).toEqual([
      ["delta", "按涨幅"],
      ["recent", "按时间"],
      ["stars", "总星标"],
    ]);
    expect(isBookmarkSortMode("delta")).toBe(true);
    expect(isBookmarkSortMode("recent")).toBe(true);
    expect(isBookmarkSortMode("stars")).toBe(true);
    expect(isBookmarkSortMode("random")).toBe(false);

    const enriched = mergeBookmarksWithRepositories(
      [
        makeBookmark({
          slug: "owner/steady-giant",
          owner: "owner",
          name: "steady-giant",
          totalStars: 120000,
          initialStars: 119500,
          bookmarkedAt: "2026-12-16T08:00:00.000Z",
        }),
        makeBookmark({
          slug: "owner/rocket-a",
          owner: "owner",
          name: "rocket-a",
          totalStars: 9000,
          initialStars: 4000,
          bookmarkedAt: "2026-12-17T08:00:00.000Z",
        }),
        makeBookmark({
          slug: "owner/rocket-b",
          owner: "owner",
          name: "rocket-b",
          totalStars: 7000,
          initialStars: 2000,
          bookmarkedAt: "2026-12-18T08:00:00.000Z",
        }),
        makeBookmark({
          slug: "owner/brand-new",
          owner: "owner",
          name: "brand-new",
          totalStars: 3000,
          initialStars: 3000,
          bookmarkedAt: "2026-12-19T08:00:00.000Z",
        }),
        makeBookmark({
          slug: "owner/alpha-tie",
          owner: "owner",
          name: "alpha-tie",
          totalStars: 3000,
          initialStars: 3000,
          bookmarkedAt: "2026-12-19T08:00:00.000Z",
        }),
      ],
      new Map(),
      null,
    );

    // By delta: rocket-b (+5000, newer) -> rocket-a (+5000, older) -> steady-giant (+500) -> alpha-tie (+0, slug asc) -> brand-new (+0)
    expect(
      sortEnrichedBookmarks(enriched, "delta").map((entry) => entry.slug),
    ).toEqual([
      "owner/rocket-b",
      "owner/rocket-a",
      "owner/steady-giant",
      "owner/alpha-tie",
      "owner/brand-new",
    ]);

    // By recent: newest bookmarkedAt first, then slug asc on identical timestamp
    expect(
      sortEnrichedBookmarks(enriched, "recent").map((entry) => entry.slug),
    ).toEqual([
      "owner/alpha-tie",
      "owner/brand-new",
      "owner/rocket-b",
      "owner/rocket-a",
      "owner/steady-giant",
    ]);

    // By stars: highest totalStars first, then bookmarkedAt desc, then slug asc
    const starsOrder: BookmarkSortMode = "stars";
    expect(
      sortEnrichedBookmarks(enriched, starsOrder).map((entry) => entry.slug),
    ).toEqual([
      "owner/steady-giant",
      "owner/rocket-a",
      "owner/rocket-b",
      "owner/alpha-tie",
      "owner/brand-new",
    ]);
  });
});

describe("createBookmarkFromRankEntry", () => {
  test("initializes Bookmark baseline stars from RankEntry totalStars with default watch shelf and normalizes invalid metrics", () => {
    const rankEntry: RankEntry = {
      rank: 2,
      slug: "astral-sh/uv",
      owner: "astral-sh",
      name: "uv",
      primaryLanguage: "Rust",
      totalStars: 48200,
      starsGained: 920,
      description: "An extremely fast Python package manager",
      briefOneLine: "Rust 编写的极速 Python 包管理器",
      rankDelta: 3,
      isNewEntry: false,
      consecutiveDays: 4,
      cumulativeAppearances: null,
    };

    const bookmark = createBookmarkFromRankEntry(
      rankEntry,
      "2026-12-23T08:00:00.000Z",
    );

    expect(bookmark).toEqual({
      slug: "astral-sh/uv",
      owner: "astral-sh",
      name: "uv",
      primaryLanguage: "Rust",
      totalStars: 48200,
      initialStars: 48200,
      shelf: "watch",
      description: "An extremely fast Python package manager",
      briefOneLine: "Rust 编写的极速 Python 包管理器",
      technologyTags: [],
      bookmarkedAt: "2026-12-23T08:00:00.000Z",
    });

    const explicitShelfBookmark = createBookmarkFromRankEntry(
      {
        ...rankEntry,
        totalStars: -10,
      },
      "2026-12-23T09:00:00.000Z",
      "try",
    );
    expect(explicitShelfBookmark.totalStars).toBe(0);
    expect(explicitShelfBookmark.initialStars).toBe(0);
    expect(explicitShelfBookmark.shelf).toBe("try");
  });
});
