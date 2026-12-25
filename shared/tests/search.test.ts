import { describe, expect, test } from "vitest";
import {
  MAX_RECENT_SEARCH_QUERIES,
  SEARCH_PAGE_SIZE,
  SEARCH_SORT_MODES,
  SEARCH_SORT_MODE_DEFINITIONS,
  buildHighlightedSlugSegments,
  buildHighlightedTextSegments,
  buildRepositorySearchIndex,
  computeSearchPagination,
  hasMoreSearchResults,
  isSearchSortMode,
  normalizeRecentSearchQueries,
  normalizeSearchQuery,
  recordRecentSearchQuery,
  resolvePrimaryLanguageForScope,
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
    expect(index.searchText).toContain("服务端渲染");
    expect(index.searchText).toContain("零配置路由");
    expect(index.searchText).toContain("web 应用");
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

  test("splits CJK/ASCII boundaries and CJK connectors while keeping technical tokens intact", () => {
    expect(normalizeSearchQuery("终端ai").tokens).toEqual(["终端", "ai"]);
    expect(normalizeSearchQuery("前端Vue框架").tokens).toEqual([
      "前端",
      "vue",
      "框架",
    ]);
    expect(normalizeSearchQuery("数据可视化与终端工具").tokens).toEqual([
      "数据可视化",
      "终端工具",
    ]);
    expect(normalizeSearchQuery("高并发的Rust代理").tokens).toEqual([
      "高并发",
      "rust",
      "代理",
    ]);
    expect(normalizeSearchQuery("C++和Next.js和C#").tokens).toEqual([
      "c++",
      "next.js",
      "c#",
    ]);
    expect(normalizeSearchQuery("vercel/next.js").tokens).toEqual([
      "vercel/next.js",
    ]);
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

describe("buildHighlightedTextSegments", () => {
  test("highlights multi-token matches case-insensitively while escaping regex metacharacters and preserving original casing", () => {
    expect(
      buildHighlightedTextSegments(
        "Modern C++ & Next.js Toolkit for C# devs",
        "  next.js  c++  C#  ",
      ),
    ).toEqual([
      { text: "Modern ", matched: false },
      { text: "C++", matched: true },
      { text: " & ", matched: false },
      { text: "Next.js", matched: true },
      { text: " Toolkit for ", matched: false },
      { text: "C#", matched: true },
      { text: " devs", matched: false },
    ]);

    expect(
      buildHighlightedTextSegments("Next.js framework", "js next.js"),
    ).toEqual([
      { text: "Next.js", matched: true },
      { text: " framework", matched: false },
    ]);

    expect(
      buildHighlightedTextSegments("面向生产环境的 React 全栈框架", "react 框架"),
    ).toEqual([
      { text: "面向生产环境的 ", matched: false },
      { text: "React", matched: true },
      { text: " 全栈", matched: false },
      { text: "框架", matched: true },
    ]);
  });

  test("returns unhighlighted text or empty segments for blank queries, empty text, or non-matching text", () => {
    expect(buildHighlightedTextSegments("", "rust")).toEqual([]);
    expect(buildHighlightedTextSegments("astral-sh/ruff", "   ")).toEqual([
      { text: "astral-sh/ruff", matched: false },
    ]);
    expect(buildHighlightedTextSegments("astral-sh/ruff", "golang")).toEqual([
      { text: "astral-sh/ruff", matched: false },
    ]);
  });

  test("highlights owner/name queries cleanly across the slash boundary", () => {
    expect(
      buildHighlightedSlugSegments("Vercel", "Next.js", "vercel/next.js"),
    ).toEqual({
      ownerSegments: [{ text: "Vercel", matched: true }],
      nameSegments: [{ text: "Next.js", matched: true }],
    });

    expect(
      buildHighlightedSlugSegments("astral-sh", "ruff", "sh/ru"),
    ).toEqual({
      ownerSegments: [
        { text: "astral-", matched: false },
        { text: "sh", matched: true },
      ],
      nameSegments: [
        { text: "ru", matched: true },
        { text: "ff", matched: false },
      ],
    });

    expect(
      buildHighlightedSlugSegments("astral-sh", "ruff", "ruff"),
    ).toEqual({
      ownerSegments: [{ text: "astral-sh", matched: false }],
      nameSegments: [{ text: "ruff", matched: true }],
    });
  });
});

describe("recent search normalization", () => {
  test("trims, collapses whitespace, deduplicates case-insensitively, ignores invalid items, and caps at 8 entries", () => {
    expect(MAX_RECENT_SEARCH_QUERIES).toBe(8);

    expect(
      normalizeRecentSearchQueries([
        "  Rust  ",
        "",
        "   ",
        42,
        null,
        "rust",
        "Next.js   SSR",
        "next.js ssr",
        "Python",
        "Go",
        "Agent",
        "CLI",
        "Vue",
        "Swift",
        "Kotlin",
        "Dart",
      ]),
    ).toEqual([
      "Rust",
      "Next.js SSR",
      "Python",
      "Go",
      "Agent",
      "CLI",
      "Vue",
      "Swift",
    ]);
  });

  test("records a new search at the front, promotes case-insensitive duplicates, ignores blank input, and respects the 8-item cap", () => {
    const initial = [
      "Rust",
      "Python",
      "Go",
      "Agent",
      "CLI",
      "Vue",
      "Swift",
      "Kotlin",
    ];

    expect(recordRecentSearchQuery(initial, "   ")).toEqual(initial);
    expect(recordRecentSearchQuery(initial, "  go  ")).toEqual([
      "go",
      "Rust",
      "Python",
      "Agent",
      "CLI",
      "Vue",
      "Swift",
      "Kotlin",
    ]);
    expect(recordRecentSearchQuery(initial, "TypeScript")).toEqual([
      "TypeScript",
      "Rust",
      "Python",
      "Go",
      "Agent",
      "CLI",
      "Vue",
      "Swift",
    ]);
  });
});

describe("search sort modes and language scope mapping", () => {
  test("exposes plain-language dual-sort definitions and validates SearchSortMode", () => {
    expect(SEARCH_SORT_MODES).toEqual(["stars", "recentRanked"]);
    expect(SEARCH_SORT_MODE_DEFINITIONS).toEqual([
      { mode: "stars", label: "总 Star 最高" },
      { mode: "recentRanked", label: "最近上榜" },
    ]);
    expect(isSearchSortMode("stars")).toBe(true);
    expect(isSearchSortMode("recentRanked")).toBe(true);
    expect(isSearchSortMode("official")).toBe(false);
    expect(isSearchSortMode(undefined)).toBe(false);
  });

  test("resolves tracked Language Scope values to GitHub primaryLanguage strings", () => {
    expect(resolvePrimaryLanguageForScope("all")).toBeNull();
    expect(resolvePrimaryLanguageForScope("python")).toBe("Python");
    expect(resolvePrimaryLanguageForScope("typescript")).toBe("TypeScript");
    expect(resolvePrimaryLanguageForScope("cpp")).toBe("C++");
    expect(resolvePrimaryLanguageForScope("csharp")).toBe("C#");
    expect(resolvePrimaryLanguageForScope("jupyter-notebook")).toBe(
      "Jupyter Notebook",
    );
  });
});
