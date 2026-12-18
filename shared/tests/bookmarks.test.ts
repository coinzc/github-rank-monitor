import { describe, expect, test } from "vitest";
import {
  filterBookmarks,
  isRepositoryCurrentlyRanked,
  mergeBookmarksWithRepositories,
  repositoryDocId,
  type Bookmark,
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
