import { describe, expect, test } from "vitest";
import {
  areActivePlacementsFresh,
  getFreshActivePlacements,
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
    const freshRepo = makeRepository({
      activePlacementsCapturedAt: "2026-12-18T12:00:00.000Z",
      activePlacements: [
        { boardKey: "weekly:python", period: "weekly", languageScope: "python", rank: 1 },
        { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 3 },
      ],
    });
    const staleRepo = makeRepository({
      activePlacementsCapturedAt: "2026-12-18T00:00:00.000Z",
      activePlacements: [
        { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 1 },
      ],
    });
    const clearedRepo = makeRepository({
      activePlacementsCapturedAt: "2026-12-18T12:00:00.000Z",
      activePlacements: [],
    });
    const legacyRepo = makeRepository();

    expect(getFreshActivePlacements(freshRepo, watermark)).toEqual([
      { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 3 },
      { boardKey: "weekly:python", period: "weekly", languageScope: "python", rank: 1 },
    ]);
    expect(getFreshActivePlacements(staleRepo, watermark)).toEqual([]);
    expect(getFreshActivePlacements(clearedRepo, watermark)).toEqual([]);
    expect(getFreshActivePlacements(legacyRepo, watermark)).toEqual([]);
    expect(getFreshActivePlacements(null, watermark)).toEqual([]);
    expect(getFreshActivePlacements(freshRepo, null)).toEqual([]);
  });
});
