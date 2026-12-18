import { describe, expect, test } from "vitest";
import {
  SEARCH_PAGE_SIZE,
  buildRepositorySearchIndex,
  computeSearchPagination,
  hasMoreSearchResults,
  normalizeSearchQuery,
} from "../src/index";

describe("buildRepositorySearchIndex", () => {
  test("normalizes owner/name, language, Brief tags/positioning, and topics into lowercase search fields", () => {
    const index = buildRepositorySearchIndex({
      slug: "Vercel/Next.js",
      primaryLanguage: "TypeScript",
      description: "The React Framework",
      topics: ["React", "NextJS"],
      brief: {
        oneLinePositioning: "面向生产环境的 React 全栈框架",
        coreHighlights: ["服务端渲染", "零配置路由"],
        typicalUseCases: ["Web 应用"],
        technologyTags: ["React", "SSR", "TypeScript"],
        generatedAt: "2026-12-18T12:00:00.000Z",
      },
    });

    expect(index.searchText).toContain("vercel/next.js");
    expect(index.searchText).toContain("typescript");
    expect(index.searchText).toContain("ssr");
    expect(index.searchText).toContain("面向生产环境的 react 全栈框架");
    expect(index.searchTokens).toEqual([
      "vercel/next.js",
      "vercel",
      "next.js",
      "typescript",
      "react",
      "ssr",
      "nextjs",
    ]);
  });

  test("handles missing Brief, language, and description cleanly", () => {
    const index = buildRepositorySearchIndex({
      slug: "astral-sh/ruff",
      primaryLanguage: null,
      description: null,
      topics: [],
      brief: null,
    });

    expect(index.searchText).toBe("astral-sh/ruff");
    expect(index.searchTokens).toEqual(["astral-sh/ruff", "astral-sh", "ruff"]);
  });
});

describe("normalizeSearchQuery", () => {
  test("trims, lowercases, deduplicates, escapes regex metacharacters, and caps tokens", () => {
    expect(normalizeSearchQuery("   ")).toEqual({
      normalizedQuery: "",
      tokens: [],
      escapedPatterns: [],
      isEmpty: true,
    });

    const parsed = normalizeSearchQuery("  C++  Next.js  c++  框架  ");
    expect(parsed).toEqual({
      normalizedQuery: "c++ next.js 框架",
      tokens: ["c++", "next.js", "框架"],
      escapedPatterns: ["c\\+\\+", "next\\.js", "框架"],
      isEmpty: false,
    });

    const capped = normalizeSearchQuery("one two three four five six seven");
    expect(capped.tokens).toHaveLength(5);

    const padded = normalizeSearchQuery(
      `${" ".repeat(40)}vercel/next.js`,
    );
    expect(padded.tokens).toEqual(["vercel/next.js"]);
  });
});

describe("search pagination boundaries", () => {
  test("clamps page index and page size safely and detects hasMore accurately", () => {
    expect(computeSearchPagination(0)).toEqual({
      offset: 0,
      limit: SEARCH_PAGE_SIZE,
    });
    expect(computeSearchPagination(2, 20)).toEqual({ offset: 40, limit: 20 });
    expect(computeSearchPagination(-3, 50)).toEqual({ offset: 0, limit: 20 });
    expect(computeSearchPagination(1.9, 0)).toEqual({ offset: 1, limit: 1 });

    expect(hasMoreSearchResults(20, 20)).toBe(true);
    expect(hasMoreSearchResults(19, 20)).toBe(false);
    expect(hasMoreSearchResults(0, 20)).toBe(false);
    expect(hasMoreSearchResults(0, 0)).toBe(false);
  });
});
