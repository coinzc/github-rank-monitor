import { describe, expect, test } from "vitest";
import {
  areActivePlacementsFresh,
  formatActivePlacementLabel,
  formatBoardKeyLabel,
  getFreshActivePlacements,
  isPeriod,
  resolveTrackedLanguageScope,
  sortActiveBoardPlacements,
  type ActiveBoardPlacement,
  type Repository,
} from "../src/index";

function makeRepository(overrides: Partial<Repository> = {}): Repository {
  return {
    slug: "astral-sh/ruff",
    owner: "astral-sh",
    name: "ruff",
    url: "https://github.com/astral-sh/ruff",
    description: "An extremely fast Python linter",
    primaryLanguage: "Rust",
    totalStars: 34250,
    forks: 1160,
    license: "MIT",
    topics: ["python", "rust"],
    openIssues: 412,
    isArchived: false,
    brief: null,
    updatedAt: "2026-12-18T12:00:00.000Z",
    ...overrides,
  };
}

describe("ActiveBoardPlacement sorting and freshness", () => {
  test("sorts placements deterministically by period (daily -> weekly -> monthly), all before single languages, rank ascending, and boardKey tie-breaker without mutating input", () => {
    const unsorted: readonly ActiveBoardPlacement[] = [
      { boardKey: "monthly:all", period: "monthly", languageScope: "all", rank: 1 },
      { boardKey: "daily:rust", period: "daily", languageScope: "rust", rank: 1 },
      { boardKey: "weekly:python", period: "weekly", languageScope: "python", rank: 2 },
      { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 5 },
      { boardKey: "weekly:all", period: "weekly", languageScope: "all", rank: 3 },
      { boardKey: "daily:python", period: "daily", languageScope: "python", rank: 1 },
      { boardKey: "daily:go", period: "daily", languageScope: "go", rank: 4 },
      { boardKey: "monthly:rust", period: "monthly", languageScope: "rust", rank: 2 },
    ];
    const snapshot = [...unsorted];

    const sorted = sortActiveBoardPlacements(unsorted);

    expect(unsorted).toEqual(snapshot);
    expect(sorted).toEqual([
      { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 5 },
      { boardKey: "daily:python", period: "daily", languageScope: "python", rank: 1 },
      { boardKey: "daily:rust", period: "daily", languageScope: "rust", rank: 1 },
      { boardKey: "daily:go", period: "daily", languageScope: "go", rank: 4 },
      { boardKey: "weekly:all", period: "weekly", languageScope: "all", rank: 3 },
      { boardKey: "weekly:python", period: "weekly", languageScope: "python", rank: 2 },
      { boardKey: "monthly:all", period: "monthly", languageScope: "all", rank: 1 },
      { boardKey: "monthly:rust", period: "monthly", languageScope: "rust", rank: 2 },
    ]);
  });

  test("validates activePlacementsCapturedAt against latest sync cycle watermark", () => {
    expect(
      areActivePlacementsFresh(
        "2026-12-18T12:00:00.000Z",
        "2026-12-18T12:00:00.000Z",
      ),
    ).toBe(true);
    expect(
      areActivePlacementsFresh(
        "2026-12-18T12:05:00.000Z",
        "2026-12-18T12:00:00.000Z",
      ),
    ).toBe(true);
    expect(
      areActivePlacementsFresh(
        "2026-12-18T00:00:00.000Z",
        "2026-12-18T12:00:00.000Z",
      ),
    ).toBe(false);
    expect(areActivePlacementsFresh(undefined, "2026-12-18T12:00:00.000Z")).toBe(
      false,
    );
    expect(areActivePlacementsFresh(null, "2026-12-18T12:00:00.000Z")).toBe(
      false,
    );
    expect(areActivePlacementsFresh("2026-12-18T12:00:00.000Z", null)).toBe(
      false,
    );
    expect(areActivePlacementsFresh("invalid", "2026-12-18T12:00:00.000Z")).toBe(
      false,
    );
    expect(areActivePlacementsFresh("2026-12-18T12:00:00.000Z", "invalid")).toBe(
      false,
    );
  });

  test("returns sorted fresh active placements and drops stale, empty, or missing placements", () => {
    const watermark = "2026-12-18T12:00:00.000Z";
    const freshRepository = makeRepository({
      activePlacementsCapturedAt: "2026-12-18T12:00:00.000Z",
      activePlacements: [
        { boardKey: "weekly:python", period: "weekly", languageScope: "python", rank: 1 },
        { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 3 },
      ],
    });
    const staleRepository = makeRepository({
      activePlacementsCapturedAt: "2026-12-18T00:00:00.000Z",
      activePlacements: [
        { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 1 },
      ],
    });
    const clearedRepository = makeRepository({
      activePlacementsCapturedAt: "2026-12-18T12:00:00.000Z",
      activePlacements: [],
    });
    const legacyRepository = makeRepository();

    expect(getFreshActivePlacements(freshRepository, watermark)).toEqual([
      { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 3 },
      { boardKey: "weekly:python", period: "weekly", languageScope: "python", rank: 1 },
    ]);
    expect(getFreshActivePlacements(staleRepository, watermark)).toEqual([]);
    expect(getFreshActivePlacements(clearedRepository, watermark)).toEqual([]);
    expect(getFreshActivePlacements(legacyRepository, watermark)).toEqual([]);
    expect(getFreshActivePlacements(null, watermark)).toEqual([]);
    expect(getFreshActivePlacements(freshRepository, null)).toEqual([]);
  });

  test("formats active board placements into concise Chinese labels with 2-digit rank padding", () => {
    expect(
      formatActivePlacementLabel({
        boardKey: "daily:all",
        period: "daily",
        languageScope: "all",
        rank: 3,
      }),
    ).toBe("日榜 #03");

    expect(
      formatActivePlacementLabel({
        boardKey: "daily:python",
        period: "daily",
        languageScope: "python",
        rank: 1,
      }),
    ).toBe("Python 日榜 #01");

    expect(
      formatActivePlacementLabel({
        boardKey: "weekly:cpp",
        period: "weekly",
        languageScope: "cpp",
        rank: 12,
      }),
    ).toBe("C++ 周榜 #12");

    expect(
      formatActivePlacementLabel({
        boardKey: "monthly:jupyter-notebook",
        period: "monthly",
        languageScope: "jupyter-notebook",
        rank: 4,
      }),
    ).toBe("Jupyter 月榜 #04");
  });

  test("formats BoardKey attribution labels cleanly for trajectory readouts", () => {
    expect(formatBoardKeyLabel("daily:all")).toBe("全语言日榜");
    expect(formatBoardKeyLabel("weekly:all")).toBe("全语言周榜");
    expect(formatBoardKeyLabel("monthly:all")).toBe("全语言月榜");
    expect(formatBoardKeyLabel("daily:python")).toBe("Python 日榜");
    expect(formatBoardKeyLabel("weekly:cpp")).toBe("C++ 周榜");
    expect(formatBoardKeyLabel("monthly:jupyter-notebook")).toBe("Jupyter 月榜");
    expect(formatBoardKeyLabel(undefined)).toBe("");
    expect(formatBoardKeyLabel("invalid:board")).toBe("");
  });

  test("filters unrecognized future period or languageScope placements safely without throwing", () => {
    const watermark = "2026-12-18T12:00:00.000Z";
    const mixedRepository = makeRepository({
      activePlacementsCapturedAt: watermark,
      activePlacements: [
        {
          boardKey: "daily:zig" as ActiveBoardPlacement["boardKey"],
          period: "daily",
          languageScope: "zig" as ActiveBoardPlacement["languageScope"],
          rank: 1,
        },
        {
          boardKey: "yearly:all" as ActiveBoardPlacement["boardKey"],
          period: "yearly" as ActiveBoardPlacement["period"],
          languageScope: "all",
          rank: 2,
        },
        {
          boardKey: "daily:all",
          period: "daily",
          languageScope: "all",
          rank: 4,
        },
      ],
    });

    expect(getFreshActivePlacements(mixedRepository, watermark)).toEqual([
      { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 4 },
    ]);
  });
});

describe("Period and tracked Language Scope helpers", () => {
  test("validates canonical Period identifiers via isPeriod", () => {
    expect(isPeriod("daily")).toBe(true);
    expect(isPeriod("weekly")).toBe(true);
    expect(isPeriod("monthly")).toBe(true);
    expect(isPeriod("yearly")).toBe(false);
    expect(isPeriod("")).toBe(false);
    expect(isPeriod(null)).toBe(false);
  });

  test("resolves tracked Language Scope from primaryLanguage strings and ignores untracked or all values", () => {
    expect(resolveTrackedLanguageScope("Python")).toBe("python");
    expect(resolveTrackedLanguageScope("  typescript  ")).toBe("typescript");
    expect(resolveTrackedLanguageScope("C++")).toBe("cpp");
    expect(resolveTrackedLanguageScope("C#")).toBe("csharp");
    expect(resolveTrackedLanguageScope("Jupyter Notebook")).toBe(
      "jupyter-notebook",
    );
    expect(resolveTrackedLanguageScope("Jupyter")).toBe("jupyter-notebook");
    expect(resolveTrackedLanguageScope("all")).toBeNull();
    expect(resolveTrackedLanguageScope("全部")).toBeNull();
    expect(resolveTrackedLanguageScope("Zig")).toBeNull();
    expect(resolveTrackedLanguageScope("")).toBeNull();
    expect(resolveTrackedLanguageScope(null)).toBeNull();
    expect(resolveTrackedLanguageScope(undefined)).toBeNull();
  });
});
