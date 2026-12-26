import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  ALL_TRACKED_BOARDS,
  DAILY_ALL_BOARD,
  LANGUAGE_SCOPE_DEFINITIONS,
  PERIODS,
  makeBoardKey,
  repositoryDocId,
  snapshotDailyArchiveDocId,
  snapshotFineDocId,
  type Board,
  type BoardKey,
  type BoardLatest,
  type DateKey,
  type DateKeyRange,
  type Repository,
  type RepositorySlug,
  type Snapshot,
} from "@github-rank-monitor/shared";
import {
  isTransientCloudBaseError,
  withCloudBaseRetry,
} from "../src/adapters/cloudbase-ranking-store.js";
import { createGitHubHttpDataSource } from "../src/adapters/github-http-data-source.js";
import type {
  BriefGenerationInput,
  BriefGenerator,
  Clock,
  GeneratedBriefPayload,
  GitHubDataSource,
  GitHubRepositoryMetadata,
  RankingStore,
} from "../src/ports.js";
import { runSyncCycle } from "../src/run-sync-cycle.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string): string {
  return readFileSync(resolve(__dirname, "fixtures", name), "utf8");
}

function buildTrendingHtml(
  entries: readonly {
    owner: string;
    name: string;
    stars: number;
    gain: number;
    description?: string;
    language?: string;
  }[],
): string {
  const articles = entries
    .map(
      (entry) => `
        <article class="Box-row">
          <h2><a href="/${entry.owner}/${entry.name}">${entry.owner} / ${entry.name}</a></h2>
          ${entry.description ? `<p>${entry.description}</p>` : ""}
          <div class="f6 color-fg-muted mt-2">
            ${entry.language ? `<span itemprop="programmingLanguage">${entry.language}</span>` : ""}
            <a href="/${entry.owner}/${entry.name}/stargazers">${entry.stars}</a>
            <a href="/${entry.owner}/${entry.name}/forks">10</a>
            <span class="float-sm-right">${entry.gain} stars today</span>
          </div>
        </article>
      `,
    )
    .join("\n");
  return `<html><body>${articles}</body></html>`;
}

interface InMemoryRankingStore extends RankingStore {
  seedBookmarkedSlugs(slugs: readonly RepositorySlug[]): void;
  inspectBoardLatest(boardKey: BoardKey): BoardLatest | null;
  inspectDailyArchive(boardKey: BoardKey, dateKey: DateKey): Snapshot | null;
  inspectFineSnapshots(boardKey: BoardKey): Snapshot[];
  countRepositories(): number;
}

function createInMemoryRankingStore(): InMemoryRankingStore {
  const boards = new Map<BoardKey, BoardLatest>();
  const dailyArchives = new Map<string, Snapshot>();
  const fineSnapshots = new Map<string, Snapshot>();
  const repositories = new Map<string, Repository>();
  let bookmarkedSlugs: RepositorySlug[] = [];

  return {
    async saveBoardLatest(boardLatest) {
      boards.set(boardLatest.boardKey, boardLatest);
    },
    async saveSnapshot(snapshot) {
      if (snapshot.isDailyArchive) {
        dailyArchives.set(
          snapshotDailyArchiveDocId(snapshot.boardKey, snapshot.dateKey),
          snapshot,
        );
      } else {
        fineSnapshots.set(
          snapshotFineDocId(snapshot.boardKey, snapshot.capturedAt),
          snapshot,
        );
      }
    },
    async getLatestDailyArchiveInRange(
      boardKey: BoardKey,
      range: DateKeyRange,
    ) {
      const matches = [...dailyArchives.values()]
        .filter(
          (snapshot) =>
            snapshot.boardKey === boardKey &&
            snapshot.dateKey >= range.startDateKey &&
            snapshot.dateKey <= range.endDateKey,
        )
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      return matches[0] ?? null;
    },
    async deleteFineSnapshotsBefore(
      boardKey: BoardKey,
      cutoffDateKey: DateKey,
    ) {
      for (const [key, snapshot] of fineSnapshots.entries()) {
        if (
          snapshot.boardKey === boardKey &&
          snapshot.dateKey < cutoffDateKey
        ) {
          fineSnapshots.delete(key);
        }
      }
    },
    async upsertRepository(repository) {
      repositories.set(repositoryDocId(repository.slug), repository);
    },
    async getRepository(slug: RepositorySlug) {
      return repositories.get(repositoryDocId(slug)) ?? null;
    },
    async getRepositories(slugs: readonly RepositorySlug[]) {
      const results: Repository[] = [];
      const seenDocIds = new Set<string>();
      for (const slug of slugs) {
        const docId = repositoryDocId(slug);
        if (seenDocIds.has(docId)) {
          continue;
        }
        seenDocIds.add(docId);
        const repository = repositories.get(docId);
        if (repository) {
          results.push(repository);
        }
      }
      return results;
    },
    async listDistinctBookmarkedSlugs() {
      return [...bookmarkedSlugs];
    },
    seedBookmarkedSlugs(slugs) {
      bookmarkedSlugs = [...slugs];
    },
    inspectBoardLatest(boardKey) {
      return boards.get(boardKey) ?? null;
    },
    inspectDailyArchive(boardKey, dateKey) {
      return dailyArchives.get(snapshotDailyArchiveDocId(boardKey, dateKey)) ?? null;
    },
    inspectFineSnapshots(boardKey) {
      return [...fineSnapshots.values()].filter(
        (snapshot) => snapshot.boardKey === boardKey,
      );
    },
    countRepositories() {
      return repositories.size;
    },
  };
}

function createStubGitHubDataSource(
  html: string,
  metadataBySlug: Record<string, GitHubRepositoryMetadata | null> = {},
  overrides: Partial<GitHubDataSource> = {},
): GitHubDataSource {
  return {
    async fetchTrendingHtml(_board: Board) {
      return html;
    },
    async fetchRepositoryMetadata(owner: string, name: string) {
      return metadataBySlug[`${owner}/${name}`] ?? null;
    },
    async fetchRepositoryReadmeExcerpt() {
      return null;
    },
    ...overrides,
  };
}

function createFixedClock(isoTimestamp: string): Clock {
  return {
    now: () => new Date(isoTimestamp),
  };
}

describe("runSyncCycle", () => {
  test("syncs daily all-languages Board from Trending HTML fixture and GitHub metadata with Day-1 cold-start suppression", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();
    const github = createStubGitHubDataSource(html, {
      "vercel/next.js": {
        description: "The React Framework",
        primaryLanguage: "TypeScript",
        totalStars: 128500,
        forks: 27320,
        license: "MIT",
        topics: ["react", "nextjs"],
      },
      "astral-sh/ruff": {
        description: null,
        primaryLanguage: "Rust",
        totalStars: 842,
        forks: 64,
        license: "MIT",
        topics: ["python", "linter"],
      },
    });
    const clock = createFixedClock("2026-12-18T12:00:00.000Z");

    await runSyncCycle(
      { github, store, clock },
      { boards: [DAILY_ALL_BOARD] },
    );

    const boardLatest = store.inspectBoardLatest(makeBoardKey(DAILY_ALL_BOARD));
    expect(boardLatest).toEqual({
      boardKey: "daily:all",
      period: "daily",
      languageScope: "all",
      dateKey: "2026-12-18",
      capturedAt: "2026-12-18T12:00:00.000Z",
      baselineDate: null,
      isColdStart: true,
      entries: [
        {
          rank: 1,
          slug: "vercel/next.js",
          owner: "vercel",
          name: "next.js",
          primaryLanguage: "TypeScript",
          totalStars: 128500,
          starsGained: 1280,
          description: "The React Framework",
          briefOneLine: null,
          technologyTags: ["react", "nextjs"],
          rankDelta: null,
          isNewEntry: false,
          consecutiveDays: 1,
          cumulativeAppearances: null,
          createdAt: null,
        },
        {
          rank: 2,
          slug: "astral-sh/ruff",
          owner: "astral-sh",
          name: "ruff",
          primaryLanguage: "Rust",
          totalStars: 842,
          starsGained: 95,
          description: null,
          briefOneLine: null,
          technologyTags: ["python", "linter"],
          rankDelta: null,
          isNewEntry: false,
          consecutiveDays: 1,
          cumulativeAppearances: null,
          createdAt: null,
        },
        {
          rank: 3,
          slug: "sindresorhus/awesome",
          owner: "sindresorhus",
          name: "awesome",
          primaryLanguage: null,
          totalStars: 340500,
          starsGained: 1200,
          description: "Awesome lists about all kinds of interesting topics",
          briefOneLine: null,
          rankDelta: null,
          isNewEntry: false,
          consecutiveDays: 1,
          cumulativeAppearances: null,
          createdAt: null,
        },
      ],
    });

    const nextRepository = await store.getRepository("vercel/next.js");
    expect(nextRepository).toEqual({
      slug: "vercel/next.js",
      owner: "vercel",
      name: "next.js",
      url: "https://github.com/vercel/next.js",
      description: "The React Framework",
      primaryLanguage: "TypeScript",
      totalStars: 128500,
      forks: 27320,
      license: "MIT",
      topics: ["react", "nextjs"],
      createdAt: null,
      pushedAt: null,
      homepage: null,
      brief: null,
      searchText: "vercel/next.js typescript react nextjs the react framework",
      searchTokens: [
        "vercel/next.js",
        "vercel",
        "next.js",
        "typescript",
        "react",
        "nextjs",
      ],
      latestRankedAt: "2026-12-18T12:00:00.000Z",
      activePlacements: [
        {
          boardKey: "daily:all",
          period: "daily",
          languageScope: "all",
          rank: 1,
        },
      ],
      activePlacementsCapturedAt: "2026-12-18T12:00:00.000Z",
      latestPeriodGains: { daily: 1280 },
      trajectory: [
        {
          dateKey: "2026-12-18",
          bestRank: 1,
          totalStars: 128500,
          boardKey: "daily:all",
        },
      ],
      updatedAt: "2026-12-18T12:00:00.000Z",
    });

    const awesomeRepository = await store.getRepository("sindresorhus/awesome");
    expect(awesomeRepository).toEqual({
      slug: "sindresorhus/awesome",
      owner: "sindresorhus",
      name: "awesome",
      url: "https://github.com/sindresorhus/awesome",
      description: "Awesome lists about all kinds of interesting topics",
      primaryLanguage: null,
      totalStars: 340500,
      forks: 28100,
      license: null,
      topics: [],
      createdAt: null,
      pushedAt: null,
      homepage: null,
      brief: null,
      searchText:
        "sindresorhus/awesome awesome lists about all kinds of interesting topics",
      searchTokens: ["sindresorhus/awesome", "sindresorhus", "awesome"],
      latestRankedAt: "2026-12-18T12:00:00.000Z",
      activePlacements: [
        {
          boardKey: "daily:all",
          period: "daily",
          languageScope: "all",
          rank: 3,
        },
      ],
      activePlacementsCapturedAt: "2026-12-18T12:00:00.000Z",
      latestPeriodGains: { daily: 1200 },
      trajectory: [
        {
          dateKey: "2026-12-18",
          bestRank: 3,
          totalStars: 340500,
          boardKey: "daily:all",
        },
      ],
      updatedAt: "2026-12-18T12:00:00.000Z",
    });
  });

  test("falls back to Trending HTML data and preserves existing license and topics when GitHub REST metadata lookup fails", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();

    await runSyncCycle(
      {
        github: createStubGitHubDataSource(html, {
          "vercel/next.js": {
            description: "The React Framework",
            primaryLanguage: "TypeScript",
            totalStars: 128500,
            forks: 27320,
            license: "MIT",
            topics: ["react", "nextjs"],
          },
        }),
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    const failingGithub: GitHubDataSource = {
      async fetchTrendingHtml() {
        return html;
      },
      async fetchRepositoryMetadata(owner, name) {
        if (`${owner}/${name}` === "vercel/next.js") {
          throw new Error("GitHub REST 502 Bad Gateway");
        }
        return null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return null;
      },
    };

    await runSyncCycle(
      {
        github: failingGithub,
        store,
        clock: createFixedClock("2026-12-18T14:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    const boardLatest = store.inspectBoardLatest("daily:all");
    expect(boardLatest?.entries[0]).toMatchObject({
      rank: 1,
      slug: "vercel/next.js",
      primaryLanguage: "TypeScript",
      totalStars: 128450,
      starsGained: 1280,
      description: "The React Framework for the Web",
    });

    const preservedRepository = await store.getRepository("vercel/next.js");
    expect(preservedRepository?.license).toBe("MIT");
    expect(preservedRepository?.topics).toEqual(["react", "nextjs"]);
  });

  test("preserves existing board_latest and fails when Trending HTML parses to zero entries", async () => {
    const validHtml = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();

    await runSyncCycle(
      {
        github: createStubGitHubDataSource(validHtml),
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    const failedResult = await runSyncCycle(
      {
        github: createStubGitHubDataSource(
          "<html><body>Unexpected page</body></html>",
        ),
        store,
        clock: createFixedClock("2026-12-18T14:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(failedResult.exceededFailureThreshold).toBe(true);
    expect(failedResult.failedBoards).toHaveLength(1);
    expect(failedResult.failedBoards[0]?.reason).toMatch(/no rank entries/i);

    const preserved = store.inspectBoardLatest("daily:all");
    expect(preserved?.capturedAt).toBe("2026-12-18T12:00:00.000Z");
    expect(preserved?.entries).toHaveLength(3);
  });

  test("assigns contiguous ranks when a malformed rank entry is skipped and handles Repositories named forks or stargazers", async () => {
    const htmlWithEdgeCases = `
      <article class="Box-row"><h2><a>broken</a></h2></article>
      <article class="Box-row">
        <h2><a href="/acme42/forks">acme42 / forks</a></h2>
        <p>A fork management toolkit</p>
        <div class="f6 color-fg-muted mt-2">
          <a href="/acme42/forks/stargazers">2,450</a>
          <a href="/acme42/forks/forks">310</a>
          <span class="float-sm-right">77 stars today</span>
        </div>
      </article>
      <article class="Box-row">
        <h2><a href="/acme42/stargazers">acme42 / stargazers</a></h2>
        <div class="f6 color-fg-muted mt-2">
          <a href="/acme42/stargazers/stargazers">512</a>
          <a href="/acme42/stargazers/forks">19</a>
          <span class="float-sm-right">18 stars today</span>
        </div>
      </article>
    `;
    const store = createInMemoryRankingStore();

    await runSyncCycle(
      {
        github: createStubGitHubDataSource(htmlWithEdgeCases),
        store,
        clock: createFixedClock("2026-12-18T10:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    const boardLatest = store.inspectBoardLatest("daily:all");
    expect(boardLatest?.entries).toMatchObject([
      {
        rank: 1,
        slug: "acme42/forks",
        totalStars: 2450,
        starsGained: 77,
        description: "A fork management toolkit",
      },
      {
        rank: 2,
        slug: "acme42/stargazers",
        totalStars: 512,
        starsGained: 18,
        description: null,
      },
    ]);

    const forksRepository = await store.getRepository("acme42/forks");
    expect(forksRepository?.forks).toBe(310);
  });

  test("overwrites idempotently when a Repository re-syncs with updated casing and metrics", async () => {
    const firstHtml = buildTrendingHtml([
      {
        owner: "OwnerA",
        name: "Tool",
        stars: 1000,
        gain: 42,
        description: "Initial description",
      },
    ]);
    const secondHtml = buildTrendingHtml([
      {
        owner: "ownera",
        name: "tool",
        stars: 1050,
        gain: 60,
        description: "Initial description",
      },
    ]);
    const store = createInMemoryRankingStore();

    await runSyncCycle(
      {
        github: createStubGitHubDataSource(firstHtml),
        store,
        clock: createFixedClock("2026-12-18T10:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    await runSyncCycle(
      {
        github: createStubGitHubDataSource(secondHtml, {
          "ownera/tool": {
            description: "Updated description",
            primaryLanguage: "Go",
            totalStars: 1050,
            forks: 12,
            license: "Apache-2.0",
            topics: ["cli"],
          },
        }),
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(store.countRepositories()).toBe(1);
    const boardLatest = store.inspectBoardLatest("daily:all");
    expect(boardLatest?.capturedAt).toBe("2026-12-18T12:00:00.000Z");
    expect(boardLatest?.entries[0]).toMatchObject({
      rank: 1,
      slug: "ownera/tool",
      primaryLanguage: "Go",
      totalStars: 1050,
      starsGained: 60,
      description: "Updated description",
    });
  });

  test("collects multiple Periods and Language Scopes independently and deduplicates metadata lookups within a cycle", async () => {
    const dailyAllHtml = loadFixture("trending-daily-all.html");
    const weeklyPythonHtml = loadFixture("trending-weekly-python.html");
    const store = createInMemoryRankingStore();
    const metadataCallCounts = new Map<string, number>();

    const htmlByBoardKey: Partial<Record<BoardKey, string>> = {
      "daily:all": dailyAllHtml,
      "weekly:python": weeklyPythonHtml,
    };

    const github: GitHubDataSource = {
      async fetchTrendingHtml(board) {
        const html = htmlByBoardKey[makeBoardKey(board)];
        if (!html) {
          throw new Error(`No fixture for ${makeBoardKey(board)}`);
        }
        return html;
      },
      async fetchRepositoryMetadata(owner, name) {
        const key = `${owner}/${name}`;
        metadataCallCounts.set(key, (metadataCallCounts.get(key) ?? 0) + 1);
        if (key === "astral-sh/ruff") {
          return {
            description: "Fast Python linter in Rust",
            primaryLanguage: "Rust",
            totalStars: 34250,
            forks: 1160,
            license: "MIT",
            topics: ["python", "rust"],
          };
        }
        return null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return null;
      },
    };

    const boards: readonly Board[] = [
      { period: "daily", languageScope: "all" },
      { period: "weekly", languageScope: "python" },
    ];

    const result = await runSyncCycle(
      {
        github,
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards },
    );

    expect(result.failedBoards).toEqual([]);
    expect(result.exceededFailureThreshold).toBe(false);
    expect(result.syncedBoards).toHaveLength(2);

    const dailyAll = store.inspectBoardLatest("daily:all");
    const weeklyPython = store.inspectBoardLatest("weekly:python");
    expect(dailyAll?.entries).toHaveLength(3);
    expect(weeklyPython?.entries).toHaveLength(2);
    expect(weeklyPython?.entries[0]).toMatchObject({
      rank: 1,
      slug: "astral-sh/ruff",
      primaryLanguage: "Rust",
      totalStars: 34250,
      starsGained: 2410,
      description: "Fast Python linter in Rust",
      consecutiveDays: null,
      cumulativeAppearances: 1,
    });

    expect(metadataCallCounts.get("astral-sh/ruff")).toBe(1);
  });

  test("defaults to collecting all tracked Periods and curated Language Scopes", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();
    const fetchedBoardKeys: BoardKey[] = [];

    const github: GitHubDataSource = {
      async fetchTrendingHtml(board) {
        fetchedBoardKeys.push(makeBoardKey(board));
        return html;
      },
      async fetchRepositoryMetadata() {
        return null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return null;
      },
    };

    const result = await runSyncCycle({
      github,
      store,
      clock: createFixedClock("2026-12-18T12:00:00.000Z"),
    });

    expect(PERIODS).toEqual(["daily", "weekly", "monthly"]);
    expect(LANGUAGE_SCOPE_DEFINITIONS.length).toBeGreaterThanOrEqual(16);
    expect(LANGUAGE_SCOPE_DEFINITIONS.length).toBeLessThanOrEqual(21);
    expect(result.syncedBoards).toHaveLength(ALL_TRACKED_BOARDS.length);
    expect(fetchedBoardKeys).toHaveLength(ALL_TRACKED_BOARDS.length);
    expect(store.inspectBoardLatest("monthly:cpp")?.entries).toHaveLength(3);
    expect(store.inspectBoardLatest("weekly:csharp")?.entries).toHaveLength(3);
  });

  test("isolates individual Board fetch and parse failures without overwriting prior board_latest or aborting healthy Boards", async () => {
    const validHtml = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();
    const boards: readonly Board[] = [
      { period: "daily", languageScope: "all" },
      { period: "daily", languageScope: "python" },
      { period: "daily", languageScope: "typescript" },
      { period: "daily", languageScope: "go" },
      { period: "daily", languageScope: "rust" },
      { period: "weekly", languageScope: "all" },
      { period: "weekly", languageScope: "python" },
      { period: "weekly", languageScope: "typescript" },
      { period: "weekly", languageScope: "go" },
      { period: "weekly", languageScope: "rust" },
      { period: "monthly", languageScope: "all" },
    ];

    await runSyncCycle(
      {
        github: createStubGitHubDataSource(validHtml),
        store,
        clock: createFixedClock("2026-12-18T10:00:00.000Z"),
      },
      { boards },
    );

    const flakyGithub: GitHubDataSource = {
      async fetchTrendingHtml(board) {
        const key = makeBoardKey(board);
        if (key === "daily:python") {
          throw new Error("HTTP 503 Service Unavailable");
        }
        if (key === "weekly:go") {
          return "<html><body>Broken markup</body></html>";
        }
        return validHtml;
      },
      async fetchRepositoryMetadata() {
        return null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return null;
      },
    };

    const result = await runSyncCycle(
      {
        github: flakyGithub,
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards },
    );

    expect(result.syncedBoards).toHaveLength(9);
    expect(result.failedBoards).toEqual([
      {
        boardKey: "daily:python",
        period: "daily",
        languageScope: "python",
        reason: "HTTP 503 Service Unavailable",
      },
      {
        boardKey: "weekly:go",
        period: "weekly",
        languageScope: "go",
        reason: "Parsed no rank entries for board weekly:go",
      },
    ]);
    expect(result.exceededFailureThreshold).toBe(false);

    expect(store.inspectBoardLatest("daily:python")?.capturedAt).toBe(
      "2026-12-18T10:00:00.000Z",
    );
    expect(store.inspectBoardLatest("weekly:go")?.capturedAt).toBe(
      "2026-12-18T10:00:00.000Z",
    );
    expect(store.inspectBoardLatest("daily:all")?.capturedAt).toBe(
      "2026-12-18T12:00:00.000Z",
    );
    expect(store.inspectBoardLatest("daily:typescript")?.capturedAt).toBe(
      "2026-12-18T12:00:00.000Z",
    );
  });

  test("flags threshold breach when an entire Language Scope fails across all three Periods consecutively", async () => {
    const validHtml = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();

    const github: GitHubDataSource = {
      async fetchTrendingHtml(board) {
        if (board.languageScope === "csharp") {
          throw new Error("HTTP 404 Not Found");
        }
        return validHtml;
      },
      async fetchRepositoryMetadata() {
        return null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return null;
      },
    };

    const result = await runSyncCycle({
      github,
      store,
      clock: createFixedClock("2026-12-18T12:00:00.000Z"),
    });

    expect(result.syncedBoards).toHaveLength(ALL_TRACKED_BOARDS.length - 3);
    expect(result.failedBoards).toHaveLength(3);
    expect(result.exceededFailureThreshold).toBe(true);
  });

  test("computes daily Baseline Snapshot deltas, new-entry flags, and consecutive streaks across UTC+8 days without same-day double counting", async () => {
    const store = createInMemoryRankingStore();

    // Day 1: 2026-12-10 23:55 UTC+8 (15:55 UTC)
    const day1Html = buildTrendingHtml([
      { owner: "vercel", name: "next.js", stars: 100000, gain: 500 },
      { owner: "astral-sh", name: "ruff", stars: 30000, gain: 400 },
      { owner: "sindresorhus", name: "awesome", stars: 340000, gain: 300 },
    ]);
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(day1Html),
        store,
        clock: createFixedClock("2026-12-10T15:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(store.inspectBoardLatest("daily:all")?.isColdStart).toBe(true);

    // Day 2 morning & night: 2026-12-11 09:55 UTC+8 & 23:55 UTC+8
    const day2Html = buildTrendingHtml([
      { owner: "astral-sh", name: "ruff", stars: 30500, gain: 500 },
      { owner: "fastapi", name: "fastapi", stars: 78000, gain: 450 },
      { owner: "vercel", name: "next.js", stars: 100400, gain: 400 },
    ]);
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(day2Html),
        store,
        clock: createFixedClock("2026-12-11T01:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(day2Html),
        store,
        clock: createFixedClock("2026-12-11T15:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    const day2Latest = store.inspectBoardLatest("daily:all");
    expect(day2Latest?.isColdStart).toBe(false);
    expect(day2Latest?.baselineDate).toBe("2026-12-10");
    expect(day2Latest?.entries).toMatchObject([
      {
        rank: 1,
        slug: "astral-sh/ruff",
        rankDelta: 1,
        isNewEntry: false,
        consecutiveDays: 2,
        cumulativeAppearances: null,
      },
      {
        rank: 2,
        slug: "fastapi/fastapi",
        rankDelta: null,
        isNewEntry: true,
        consecutiveDays: 1,
        cumulativeAppearances: null,
      },
      {
        rank: 3,
        slug: "vercel/next.js",
        rankDelta: -2,
        isNewEntry: false,
        consecutiveDays: 2,
        cumulativeAppearances: null,
        recentStars: [100000, 100400],
      },
    ]);
    expect(day2Latest?.entries[1]?.recentStars).toBeUndefined();

    // Daily archive for 2026-12-11 reflects the 23:55 UTC+8 final run
    expect(
      store.inspectDailyArchive("daily:all", "2026-12-11")?.capturedAt,
    ).toBe("2026-12-11T15:55:00.000Z");

    // Day 3: vercel/next.js hits streak 3; sindresorhus/awesome returns after a 1-day gap -> new entry, streak 1
    const day3Html = buildTrendingHtml([
      { owner: "vercel", name: "next.js", stars: 101000, gain: 600 },
      { owner: "sindresorhus", name: "awesome", stars: 341000, gain: 500 },
    ]);
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(day3Html),
        store,
        clock: createFixedClock("2026-12-12T15:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    const day3Latest = store.inspectBoardLatest("daily:all");
    expect(day3Latest?.baselineDate).toBe("2026-12-11");
    expect(day3Latest?.entries).toMatchObject([
      {
        rank: 1,
        slug: "vercel/next.js",
        rankDelta: 2,
        isNewEntry: false,
        consecutiveDays: 3,
        recentStars: [100000, 100400, 101000],
      },
      {
        rank: 2,
        slug: "sindresorhus/awesome",
        rankDelta: null,
        isNewEntry: true,
        consecutiveDays: 1,
        recentStars: [340000, 341000],
      },
    ]);
  });

  test("computes weekly and monthly Baseline Snapshot deltas and cumulative historical appearances across periods", async () => {
    const store = createInMemoryRankingStore();
    const weeklyBoard: Board = { period: "weekly", languageScope: "all" };
    const monthlyBoard: Board = { period: "monthly", languageScope: "all" };

    // Week 49 (Sun 2026-12-06 23:55 UTC+8)
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(
          buildTrendingHtml([
            { owner: "astral-sh", name: "ruff", stars: 30000, gain: 2000 },
          ]),
        ),
        store,
        clock: createFixedClock("2026-12-06T15:55:00.000Z"),
      },
      { boards: [weeklyBoard] },
    );

    // Week 50 (Sun 2026-12-13 23:55 UTC+8): ruff drops off, fastapi enters
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(
          buildTrendingHtml([
            { owner: "fastapi", name: "fastapi", stars: 78000, gain: 1900 },
          ]),
        ),
        store,
        clock: createFixedClock("2026-12-13T15:55:00.000Z"),
      },
      { boards: [weeklyBoard] },
    );

    // Week 51: ruff returns after a gap week; two runs in W51 must NOT double-count (cumulative = 2)
    const week51Html = buildTrendingHtml([
      { owner: "astral-sh", name: "ruff", stars: 34000, gain: 2100 },
      { owner: "fastapi", name: "fastapi", stars: 79000, gain: 1700 },
    ]);
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(week51Html),
        store,
        clock: createFixedClock("2026-12-18T03:55:00.000Z"),
      },
      { boards: [weeklyBoard] },
    );
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(week51Html),
        store,
        clock: createFixedClock("2026-12-18T15:55:00.000Z"),
      },
      { boards: [weeklyBoard] },
    );

    const week51Latest = store.inspectBoardLatest("weekly:all");
    expect(week51Latest?.isColdStart).toBe(false);
    expect(week51Latest?.baselineDate).toBe("2026-12-13");
    expect(week51Latest?.entries).toMatchObject([
      {
        rank: 1,
        slug: "astral-sh/ruff",
        rankDelta: null,
        isNewEntry: true,
        consecutiveDays: null,
        cumulativeAppearances: 2,
      },
      {
        rank: 2,
        slug: "fastapi/fastapi",
        rankDelta: -1,
        isNewEntry: false,
        consecutiveDays: null,
        cumulativeAppearances: 2,
      },
    ]);

    // Monthly: Nov 30 -> Dec 18
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(
          buildTrendingHtml([
            { owner: "vercel", name: "next.js", stars: 120000, gain: 5000 },
            { owner: "astral-sh", name: "ruff", stars: 30000, gain: 4000 },
          ]),
        ),
        store,
        clock: createFixedClock("2026-11-30T15:55:00.000Z"),
      },
      { boards: [monthlyBoard] },
    );

    await runSyncCycle(
      {
        github: createStubGitHubDataSource(
          buildTrendingHtml([
            { owner: "astral-sh", name: "ruff", stars: 34000, gain: 6000 },
          ]),
        ),
        store,
        clock: createFixedClock("2026-12-18T15:55:00.000Z"),
      },
      { boards: [monthlyBoard] },
    );

    const decLatest = store.inspectBoardLatest("monthly:all");
    expect(decLatest?.baselineDate).toBe("2026-11-30");
    expect(decLatest?.entries[0]).toMatchObject({
      rank: 1,
      slug: "astral-sh/ruff",
      rankDelta: 1,
      isNewEntry: false,
      consecutiveDays: null,
      cumulativeAppearances: 2,
    });
  });

  test("prunes non-archive 2-hour Snapshots older than 7 UTC+8 days while preserving permanent daily archives", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();

    // 2026-12-10: two runs (8 days before Dec 18 -> fine snapshots pruned, daily archive preserved)
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(html),
        store,
        clock: createFixedClock("2026-12-10T01:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(html),
        store,
        clock: createFixedClock("2026-12-10T15:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    // 2026-12-11: exactly 7 days before Dec 18 -> fine snapshot kept
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(html),
        store,
        clock: createFixedClock("2026-12-11T01:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    // 2026-12-18: triggers pruning for dateKey < 2026-12-11
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(html),
        store,
        clock: createFixedClock("2026-12-18T15:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    const remainingFineDateKeys = store
      .inspectFineSnapshots("daily:all")
      .map((snapshot) => snapshot.dateKey);
    expect(remainingFineDateKeys).toEqual(["2026-12-11", "2026-12-18"]);

    const preservedArchive = store.inspectDailyArchive(
      "daily:all",
      "2026-12-10",
    );
    expect(preservedArchive?.isDailyArchive).toBe(true);
    expect(preservedArchive?.capturedAt).toBe("2026-12-10T15:55:00.000Z");
  });

  test("generates structured Chinese Brief from README excerpt, caches for 90 days across Boards, and refreshes after 90 days", async () => {
    const dailyAllHtml = loadFixture("trending-daily-all.html");
    const weeklyPythonHtml = loadFixture("trending-weekly-python.html");
    const store = createInMemoryRankingStore();

    const readmeCalls: { slug: string; maxChars: number }[] = [];
    const briefCalls: BriefGenerationInput[] = [];
    let briefVersion = 1;

    const github: GitHubDataSource = {
      async fetchTrendingHtml(board) {
        return board.period === "daily" ? dailyAllHtml : weeklyPythonHtml;
      },
      async fetchRepositoryMetadata() {
        return null;
      },
      async fetchRepositoryReadmeExcerpt(owner, name, maxChars) {
        const slug = `${owner}/${name}`;
        readmeCalls.push({ slug, maxChars });
        return `# ${slug}\nDetailed README content for ${slug}`;
      },
    };

    const briefGenerator: BriefGenerator = {
      async generateBrief(input) {
        briefCalls.push(input);
        return {
          oneLinePositioning: `${input.slug} 中文定位 v${briefVersion}`,
          coreHighlights: ["高性能核心架构", "开箱即用的开发体验"],
          typicalUseCases: ["生产级工程实践"],
          technologyTags: ["TypeScript", "开源工具"],
        };
      },
    };

    const boards: readonly Board[] = [
      { period: "daily", languageScope: "all" },
      { period: "weekly", languageScope: "python" },
    ];

    // Day 0: generates Brief once per unique Repository (4 unique Repositories across 2 Boards)
    await runSyncCycle(
      {
        github,
        store,
        briefGenerator,
        clock: createFixedClock("2026-11-01T12:00:00.000Z"),
      },
      { boards },
    );

    expect(briefCalls).toHaveLength(4);
    expect(readmeCalls.every((call) => call.maxChars === 2000)).toBe(true);
    expect(
      briefCalls.find((call) => call.slug === "astral-sh/ruff")?.readmeExcerpt,
    ).toContain("Detailed README content for astral-sh/ruff");

    const ruffRepository = await store.getRepository("astral-sh/ruff");
    expect(ruffRepository?.brief).toEqual({
      oneLinePositioning: "astral-sh/ruff 中文定位 v1",
      coreHighlights: ["高性能核心架构", "开箱即用的开发体验"],
      typicalUseCases: ["生产级工程实践"],
      technologyTags: ["TypeScript", "开源工具"],
      generatedAt: "2026-11-01T12:00:00.000Z",
    });
    expect(ruffRepository?.searchText).toContain("astral-sh/ruff 中文定位 v1");
    expect(ruffRepository?.searchTokens).toContain("开源工具");
    expect(
      store.inspectBoardLatest("daily:all")?.entries[1]?.briefOneLine,
    ).toBe("astral-sh/ruff 中文定位 v1");
    expect(
      store.inspectBoardLatest("weekly:python")?.entries[0]?.briefOneLine,
    ).toBe("astral-sh/ruff 中文定位 v1");

    // Day 90 minus 1 second (< 90 days): reuses cached Briefs with zero README fetches or LLM calls
    briefVersion = 2;
    await runSyncCycle(
      {
        github,
        store,
        briefGenerator,
        clock: createFixedClock("2027-01-30T11:59:59.000Z"),
      },
      { boards },
    );

    expect(briefCalls).toHaveLength(4);
    expect(readmeCalls).toHaveLength(4);
    expect(
      store.inspectBoardLatest("daily:all")?.entries[1]?.briefOneLine,
    ).toBe("astral-sh/ruff 中文定位 v1");

    // Day 90 (>= 90 days): expired Briefs refresh automatically
    await runSyncCycle(
      {
        github,
        store,
        briefGenerator,
        clock: createFixedClock("2027-01-30T12:00:00.000Z"),
      },
      { boards },
    );

    expect(briefCalls).toHaveLength(8);
    expect(
      store.inspectBoardLatest("daily:all")?.entries[1]?.briefOneLine,
    ).toBe("astral-sh/ruff 中文定位 v2");
    expect(
      (await store.getRepository("astral-sh/ruff"))?.brief?.generatedAt,
    ).toBe("2027-01-30T12:00:00.000Z");
  });

  test("falls back non-blockingly on LLM timeouts and malformed payloads and backfills missing Briefs on next cycle", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();
    const github = createStubGitHubDataSource(html);

    const flakyBriefGenerator: BriefGenerator = {
      async generateBrief(input) {
        if (input.slug === "vercel/next.js") {
          throw new Error("LLM request timed out");
        }
        if (input.slug === "astral-sh/ruff") {
          // Malformed payload: only 1 highlight (requires 2-4)
          return {
            oneLinePositioning: "不合法条目",
            coreHighlights: ["只有一条亮点"],
            typicalUseCases: ["通用"],
            technologyTags: ["Rust"],
          };
        }
        return {
          oneLinePositioning: "精选开源清单聚合仓库",
          coreHighlights: ["覆盖主流技术方向", "社区持续维护更新"],
          typicalUseCases: ["按主题发现高质量开源项目"],
          technologyTags: ["Awesome", "资源导航"],
        };
      },
    };

    const firstResult = await runSyncCycle(
      {
        github,
        store,
        briefGenerator: flakyBriefGenerator,
        clock: createFixedClock("2026-12-18T10:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(firstResult.failedBoards).toEqual([]);
    expect(firstResult.exceededFailureThreshold).toBe(false);
    expect(firstResult.briefFailures).toHaveLength(2);

    const firstBoard = store.inspectBoardLatest("daily:all");
    expect(firstBoard?.entries[0]?.briefOneLine).toBeNull();
    expect(firstBoard?.entries[0]?.description).toBe(
      "The React Framework for the Web",
    );
    expect(firstBoard?.entries[1]?.briefOneLine).toBeNull();
    expect(firstBoard?.entries[2]?.briefOneLine).toBe("精选开源清单聚合仓库");
    expect((await store.getRepository("vercel/next.js"))?.brief).toBeNull();
    expect((await store.getRepository("astral-sh/ruff"))?.brief).toBeNull();

    // Next cycle: LLM recovers; only the 2 missing Briefs are generated (awesome stays cached)
    const backfilledSlugs: string[] = [];
    const healthyBriefGenerator: BriefGenerator = {
      async generateBrief(input): Promise<GeneratedBriefPayload> {
        backfilledSlugs.push(input.slug);
        return {
          oneLinePositioning: `${input.slug} 补齐中文定位`,
          coreHighlights: ["亮点一", "亮点二"],
          typicalUseCases: ["场景一"],
          technologyTags: ["开源"],
        };
      },
    };

    const secondResult = await runSyncCycle(
      {
        github,
        store,
        briefGenerator: healthyBriefGenerator,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(secondResult.briefFailures).toEqual([]);
    expect(backfilledSlugs).toEqual(["vercel/next.js", "astral-sh/ruff"]);
    const secondBoard = store.inspectBoardLatest("daily:all");
    expect(secondBoard?.entries[0]?.briefOneLine).toBe(
      "vercel/next.js 补齐中文定位",
    );
    expect(secondBoard?.entries[1]?.briefOneLine).toBe(
      "astral-sh/ruff 补齐中文定位",
    );
    expect(secondBoard?.entries[2]?.briefOneLine).toBe("精选开源清单聚合仓库");
  });

  test("defers Brief generation on transient README fetch errors and trips circuit breaker after consecutive LLM failures", async () => {
    const htmlWithSevenEntries = buildTrendingHtml([
      { owner: "org", name: "one", stars: 1000, gain: 50 },
      { owner: "org", name: "two", stars: 900, gain: 45 },
      { owner: "org", name: "three", stars: 800, gain: 40 },
      { owner: "org", name: "four", stars: 700, gain: 35 },
      { owner: "org", name: "five", stars: 600, gain: 30 },
      { owner: "org", name: "six", stars: 500, gain: 25 },
      { owner: "org", name: "seven", stars: 400, gain: 20 },
    ]);
    const store = createInMemoryRankingStore();
    const llmCalls: string[] = [];

    const github = createStubGitHubDataSource(htmlWithSevenEntries, {}, {
      async fetchRepositoryReadmeExcerpt(owner, name) {
        if (`${owner}/${name}` === "org/one") {
          throw new Error("GitHub 502 while fetching README");
        }
        return `# ${owner}/${name}`;
      },
    });

    const outageBriefGenerator: BriefGenerator = {
      async generateBrief(input) {
        llmCalls.push(input.slug);
        throw new Error("LLM 503 outage");
      },
    };

    const result = await runSyncCycle(
      {
        github,
        store,
        briefGenerator: outageBriefGenerator,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    // Board still publishes all 7 entries cleanly
    expect(result.failedBoards).toEqual([]);
    expect(store.inspectBoardLatest("daily:all")?.entries).toHaveLength(7);

    // org/one was deferred due to transient README error (never hit LLM or cached a shallow Brief)
    // org/two..org/six hit 5 consecutive LLM failures -> circuit breaker skips org/seven without calling LLM
    expect(llmCalls).toEqual([
      "org/two",
      "org/three",
      "org/four",
      "org/five",
      "org/six",
    ]);
    expect(result.briefFailures).toHaveLength(7);
    expect(result.briefFailures[0]?.reason).toMatch(/README fetch failed/i);
    expect(result.briefFailures[6]?.reason).toMatch(/consecutive/i);
    expect((await store.getRepository("org/one"))?.brief).toBeNull();
  });

  test("maintains bounded 30-day recorded trajectory on repositories using best daily rank without polling unranked days", async () => {
    const store = createInMemoryRankingStore();

    // 2026-11-10 (>30 days before Dec 15)
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(
          buildTrendingHtml([
            { owner: "vercel", name: "next.js", stars: 120000, gain: 300 },
          ]),
        ),
        store,
        clock: createFixedClock("2026-11-10T15:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    // 2026-12-10: ranked #2 on daily:all, #1 on daily:typescript, #3 on weekly:all
    const dec10Boards: readonly Board[] = [
      { period: "daily", languageScope: "all" },
      { period: "daily", languageScope: "typescript" },
      { period: "weekly", languageScope: "all" },
    ];
    const dec10Github = createStubGitHubDataSource("", {}, {
      async fetchTrendingHtml(board) {
        const key = makeBoardKey(board);
        if (key === "daily:all") {
          return buildTrendingHtml([
            { owner: "astral-sh", name: "ruff", stars: 30000, gain: 600 },
            { owner: "vercel", name: "next.js", stars: 125000, gain: 450 },
          ]);
        }
        if (key === "daily:typescript") {
          return buildTrendingHtml([
            { owner: "vercel", name: "next.js", stars: 125000, gain: 450 },
          ]);
        }
        return buildTrendingHtml([
          { owner: "a", name: "one", stars: 1000, gain: 100 },
          { owner: "b", name: "two", stars: 1000, gain: 100 },
          { owner: "vercel", name: "next.js", stars: 125000, gain: 2400 },
        ]);
      },
    });

    await runSyncCycle(
      {
        github: dec10Github,
        store,
        clock: createFixedClock("2026-12-10T15:55:00.000Z"),
      },
      { boards: dec10Boards },
    );

    // 2026-12-12: vercel/next.js is NOT ranked -> must NOT be polled or get a synthetic point
    const metadataRequests: string[] = [];
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(
          buildTrendingHtml([
            { owner: "astral-sh", name: "ruff", stars: 31000, gain: 500 },
          ]),
          {},
          {
            async fetchRepositoryMetadata(owner, name) {
              metadataRequests.push(`${owner}/${name}`);
              return null;
            },
          },
        ),
        store,
        clock: createFixedClock("2026-12-12T15:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );
    expect(metadataRequests).toEqual(["astral-sh/ruff"]);

    // 2026-12-15: vercel/next.js returns at #3 -> 2026-11-10 (>30d) is pruned, Dec 12 omitted
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(
          buildTrendingHtml([
            { owner: "a", name: "one", stars: 1000, gain: 50 },
            { owner: "b", name: "two", stars: 1000, gain: 40 },
            { owner: "vercel", name: "next.js", stars: 128000, gain: 520 },
          ]),
        ),
        store,
        clock: createFixedClock("2026-12-15T15:55:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    const nextRepository = await store.getRepository("vercel/next.js");
    expect(nextRepository?.latestRankedAt).toBe("2026-12-15T15:55:00.000Z");
    expect(nextRepository?.latestPeriodGains).toEqual({
      daily: 520,
    });
    expect(nextRepository?.trajectory).toEqual([
      {
        dateKey: "2026-12-10",
        bestRank: 1,
        totalStars: 125000,
        boardKey: "daily:typescript",
      },
      {
        dateKey: "2026-12-15",
        bestRank: 3,
        totalStars: 128000,
        boardKey: "daily:all",
      },
    ]);
  });

  test("does not mutate Repository trajectory when Board persistence fails", async () => {
    const baseStore = createInMemoryRankingStore();
    const failingStore: RankingStore = {
      ...baseStore,
      async saveBoardLatest() {
        throw new Error("CloudBase write timeout");
      },
    };

    const result = await runSyncCycle(
      {
        github: createStubGitHubDataSource(loadFixture("trending-daily-all.html")),
        store: failingStore,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(result.failedBoards).toHaveLength(1);
    expect(await baseStore.getRepository("vercel/next.js")).toBeNull();
  });

  test("flushes Repositories incrementally after each Board and respects per-cycle Brief budget while prioritizing daily:all", async () => {
    const store = createInMemoryRankingStore();
    const persistedBeforeSecondBoard: boolean[] = [];
    const generatedSlugs: string[] = [];

    const htmlByBoardKey: Record<string, string> = {
      "daily:python": buildTrendingHtml([
        { owner: "py", name: "one", stars: 1000, gain: 100 },
        { owner: "py", name: "two", stars: 900, gain: 80 },
      ]),
      "daily:all": buildTrendingHtml([
        { owner: "home", name: "featured", stars: 5000, gain: 300 },
      ]),
    };

    const github: GitHubDataSource = {
      async fetchTrendingHtml(board) {
        const key = makeBoardKey(board);
        if (key === "daily:all") {
          const pyOne = await store.getRepository("py/one");
          persistedBeforeSecondBoard.push(pyOne !== null);
        }
        return htmlByBoardKey[key] ?? "";
      },
      async fetchRepositoryMetadata() {
        return null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return "# README";
      },
    };

    const briefGenerator: BriefGenerator = {
      async generateBrief(input) {
        generatedSlugs.push(input.slug);
        return {
          oneLinePositioning: `速览 ${input.slug}`,
          coreHighlights: ["亮点 A", "亮点 B"],
          typicalUseCases: ["场景 A"],
          technologyTags: ["Tag"],
        };
      },
    };

    const result = await runSyncCycle(
      {
        github,
        store,
        briefGenerator,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      {
        boards: [
          { period: "daily", languageScope: "python" },
          DAILY_ALL_BOARD,
        ],
        maxBriefGenerationsPerCycle: 1,
        repositoryConcurrency: 2,
      },
    );

    expect(result.syncedBoards).toHaveLength(2);
    // Repositories from daily:python were already flushed before daily:all started
    expect(persistedBeforeSecondBoard).toEqual([true]);
    // Non-homepage Boards respected budget (1 brief), while daily:all still got its Brief
    expect(generatedSlugs).toEqual(["py/one", "home/featured"]);
    expect((await store.getRepository("py/one"))?.brief?.oneLinePositioning).toBe(
      "速览 py/one",
    );
    expect((await store.getRepository("py/two"))?.brief).toBeNull();
    expect(
      (await store.getRepository("home/featured"))?.brief?.oneLinePositioning,
    ).toBe("速览 home/featured");
  });

  test("extracts created_at, pushed_at, and sanitized HTTP/HTTPS homepage via GitHub HTTP adapter without extra requests and materializes createdAt onto board_latest and snapshots", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();
    const requestedUrls: string[] = [];

    const stubFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);

      if (url === "https://github.com/trending?since=daily") {
        return new Response(html, {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }

      if (url === "https://api.github.com/repos/vercel/next.js") {
        return new Response(
          JSON.stringify({
            description: "The React Framework",
            language: "TypeScript",
            stargazers_count: 128500,
            forks_count: 27320,
            license: { spdx_id: "MIT" },
            topics: ["react", "nextjs"],
            created_at: "2026-12-05T08:00:00Z",
            pushed_at: "2026-12-18T10:30:00Z",
            homepage: "  https://nextjs.org  ",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url === "https://api.github.com/repos/astral-sh/ruff") {
        return new Response(
          JSON.stringify({
            description: "Fast Python linter",
            language: "Rust",
            stargazers_count: 34000,
            forks_count: 1100,
            license: { spdx_id: "MIT" },
            topics: ["python"],
            created_at: "2022-08-09T12:00:00Z",
            pushed_at: "2026-12-18T09:00:00Z",
            homepage: "javascript:alert(1)",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url === "https://api.github.com/repos/sindresorhus/awesome") {
        return new Response(
          JSON.stringify({
            description: "Awesome lists",
            language: null,
            stargazers_count: 340500,
            forks_count: 28100,
            license: null,
            topics: [],
            created_at: null,
            pushed_at: "",
            homepage: "   ",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response("Not Found", { status: 404 });
    };

    const github = createGitHubHttpDataSource({ fetch: stubFetch });

    await runSyncCycle(
      {
        github,
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    // Zero additional HTTP requests beyond Trending HTML + 1 metadata request per Repository
    expect(requestedUrls).toEqual([
      "https://github.com/trending?since=daily",
      "https://api.github.com/repos/vercel/next.js",
      "https://api.github.com/repos/astral-sh/ruff",
      "https://api.github.com/repos/sindresorhus/awesome",
    ]);

    expect(await store.getRepository("vercel/next.js")).toMatchObject({
      createdAt: "2026-12-05T08:00:00Z",
      pushedAt: "2026-12-18T10:30:00Z",
      homepage: "https://nextjs.org",
    });
    expect(await store.getRepository("astral-sh/ruff")).toMatchObject({
      createdAt: "2022-08-09T12:00:00Z",
      pushedAt: "2026-12-18T09:00:00Z",
      homepage: null,
    });
    expect(await store.getRepository("sindresorhus/awesome")).toMatchObject({
      createdAt: null,
      pushedAt: null,
      homepage: null,
    });

    const boardLatest = store.inspectBoardLatest("daily:all");
    expect(boardLatest?.entries.map((entry) => entry.createdAt)).toEqual([
      "2026-12-05T08:00:00Z",
      "2022-08-09T12:00:00Z",
      null,
    ]);

    const dailyArchive = store.inspectDailyArchive("daily:all", "2026-12-18");
    expect(dailyArchive?.entries.map((entry) => entry.createdAt)).toEqual([
      "2026-12-05T08:00:00Z",
      "2022-08-09T12:00:00Z",
      null,
    ]);

    const fineSnapshots = store.inspectFineSnapshots("daily:all");
    expect(fineSnapshots).toHaveLength(1);
    expect(fineSnapshots[0]?.entries.map((entry) => entry.createdAt)).toEqual([
      "2026-12-05T08:00:00Z",
      "2022-08-09T12:00:00Z",
      null,
    ]);
  });

  test("preserves stored createdAt, pushedAt, and homepage when a later cycle metadata lookup fails, and clears homepage when explicitly removed", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();

    // Cycle 1: initial metadata populates lifecycle fields
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(html, {
          "vercel/next.js": {
            description: "The React Framework",
            primaryLanguage: "TypeScript",
            totalStars: 128500,
            forks: 27320,
            license: "MIT",
            topics: ["react", "nextjs"],
            createdAt: "2026-12-10T08:00:00Z",
            pushedAt: "2026-12-18T10:00:00Z",
            homepage: "https://nextjs.org",
          },
        }),
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    // Cycle 2: metadata fetch fails for vercel/next.js -> must preserve existing values and still materialize createdAt
    await runSyncCycle(
      {
        github: {
          async fetchTrendingHtml() {
            return html;
          },
          async fetchRepositoryMetadata(owner, name) {
            if (`${owner}/${name}` === "vercel/next.js") {
              throw new Error("GitHub REST 503 Service Unavailable");
            }
            return null;
          },
          async fetchRepositoryReadmeExcerpt() {
            return null;
          },
        },
        store,
        clock: createFixedClock("2026-12-19T00:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(await store.getRepository("vercel/next.js")).toMatchObject({
      createdAt: "2026-12-10T08:00:00Z",
      pushedAt: "2026-12-18T10:00:00Z",
      homepage: "https://nextjs.org",
    });
    expect(store.inspectBoardLatest("daily:all")?.entries[0]?.createdAt).toBe(
      "2026-12-10T08:00:00Z",
    );
    expect(
      store.inspectDailyArchive("daily:all", "2026-12-19")?.entries[0]
        ?.createdAt,
    ).toBe("2026-12-10T08:00:00Z");

    // Cycle 3: metadata recovers with newer pushedAt and explicitly cleared homepage
    await runSyncCycle(
      {
        github: createStubGitHubDataSource(html, {
          "vercel/next.js": {
            description: "The React Framework",
            primaryLanguage: "TypeScript",
            totalStars: 129000,
            forks: 27400,
            license: "MIT",
            topics: ["react", "nextjs"],
            createdAt: "2026-12-10T08:00:00Z",
            pushedAt: "2026-12-19T11:45:00Z",
            homepage: null,
          },
        }),
        store,
        clock: createFixedClock("2026-12-19T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(await store.getRepository("vercel/next.js")).toMatchObject({
      createdAt: "2026-12-10T08:00:00Z",
      pushedAt: "2026-12-19T11:45:00Z",
      homepage: null,
    });
  });

  test("extracts open_issues_count and archived via GitHub HTTP adapter with zero extra HTTP requests and omits missing values", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();
    const requestedUrls: string[] = [];

    const stubFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);

      if (url === "https://github.com/trending?since=daily") {
        return new Response(html, {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }

      if (url === "https://api.github.com/repos/vercel/next.js") {
        return new Response(
          JSON.stringify({
            description: "The React Framework",
            language: "TypeScript",
            stargazers_count: 128500,
            forks_count: 27320,
            open_issues_count: 2940,
            archived: false,
            license: { spdx_id: "MIT" },
            topics: ["react", "nextjs"],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url === "https://api.github.com/repos/astral-sh/ruff") {
        return new Response(
          JSON.stringify({
            description: "Fast Python linter",
            language: "Rust",
            stargazers_count: 34000,
            forks_count: 1100,
            open_issues_count: 0,
            archived: true,
            license: { spdx_id: "MIT" },
            topics: ["python"],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url === "https://api.github.com/repos/sindresorhus/awesome") {
        return new Response(
          JSON.stringify({
            description: "Awesome lists",
            language: null,
            stargazers_count: 340500,
            forks_count: 28100,
            license: null,
            topics: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response("Not Found", { status: 404 });
    };

    const github = createGitHubHttpDataSource({ fetch: stubFetch });

    await runSyncCycle(
      {
        github,
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(requestedUrls).toEqual([
      "https://github.com/trending?since=daily",
      "https://api.github.com/repos/vercel/next.js",
      "https://api.github.com/repos/astral-sh/ruff",
      "https://api.github.com/repos/sindresorhus/awesome",
    ]);

    expect(await store.getRepository("vercel/next.js")).toMatchObject({
      openIssues: 2940,
      isArchived: false,
    });
    expect(await store.getRepository("astral-sh/ruff")).toMatchObject({
      openIssues: 0,
      isArchived: true,
    });
    const awesomeRepository = await store.getRepository("sindresorhus/awesome");
    expect(awesomeRepository?.openIssues).toBeUndefined();
    expect(awesomeRepository?.isArchived).toBeUndefined();
  });

  test("preserves stored openIssues and isArchived when metadata fetch fails and updates them on recovery", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();

    await runSyncCycle(
      {
        github: createStubGitHubDataSource(html, {
          "vercel/next.js": {
            description: "The React Framework",
            primaryLanguage: "TypeScript",
            totalStars: 128500,
            forks: 27320,
            openIssues: 120,
            isArchived: false,
            license: "MIT",
            topics: ["react"],
          },
        }),
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    await runSyncCycle(
      {
        github: {
          async fetchTrendingHtml() {
            return html;
          },
          async fetchRepositoryMetadata() {
            throw new Error("GitHub REST 502");
          },
          async fetchRepositoryReadmeExcerpt() {
            return null;
          },
        },
        store,
        clock: createFixedClock("2026-12-19T00:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(await store.getRepository("vercel/next.js")).toMatchObject({
      openIssues: 120,
      isArchived: false,
    });

    await runSyncCycle(
      {
        github: createStubGitHubDataSource(html, {
          "vercel/next.js": {
            description: "The React Framework",
            primaryLanguage: "TypeScript",
            totalStars: 129000,
            forks: 27400,
            openIssues: 0,
            isArchived: true,
            license: "MIT",
            topics: ["react"],
          },
        }),
        store,
        clock: createFixedClock("2026-12-19T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(await store.getRepository("vercel/next.js")).toMatchObject({
      openIssues: 0,
      isArchived: true,
    });
  });

  test("aggregates activePlacements across synced Boards in deterministic order, excludes failed Boards, and replaces stale placements on subsequent cycles", async () => {
    const baseStore = createInMemoryRankingStore();
    let failWeeklyAll = true;
    const store: RankingStore = {
      ...baseStore,
      async saveBoardLatest(boardLatest) {
        if (failWeeklyAll && boardLatest.boardKey === "weekly:all") {
          throw new Error("CloudBase timeout on weekly:all");
        }
        await baseStore.saveBoardLatest(boardLatest);
      },
    };

    const htmlByBoardKey: Partial<Record<BoardKey, string>> = {
      "monthly:all": buildTrendingHtml([
        { owner: "astral-sh", name: "ruff", stars: 34000, gain: 4000 },
      ]),
      "weekly:all": buildTrendingHtml([
        { owner: "astral-sh", name: "ruff", stars: 34000, gain: 1200 },
      ]),
      "weekly:python": buildTrendingHtml([
        { owner: "other", name: "lib", stars: 5000, gain: 300 },
        { owner: "astral-sh", name: "ruff", stars: 34000, gain: 1200 },
      ]),
      "daily:rust": buildTrendingHtml([
        { owner: "astral-sh", name: "ruff", stars: 34000, gain: 250 },
      ]),
      "daily:python": buildTrendingHtml([
        { owner: "astral-sh", name: "ruff", stars: 34000, gain: 250 },
      ]),
      "daily:all": buildTrendingHtml([
        { owner: "alpha", name: "one", stars: 9000, gain: 600 },
        { owner: "beta", name: "two", stars: 8000, gain: 500 },
        { owner: "gamma", name: "three", stars: 7000, gain: 400 },
        { owner: "astral-sh", name: "ruff", stars: 34000, gain: 250 },
      ]),
    };

    const github: GitHubDataSource = {
      async fetchTrendingHtml(board) {
        const html = htmlByBoardKey[makeBoardKey(board)];
        if (!html) {
          throw new Error(`Unexpected board ${makeBoardKey(board)}`);
        }
        return html;
      },
      async fetchRepositoryMetadata() {
        return null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return null;
      },
    };

    await runSyncCycle(
      {
        github,
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      {
        boards: [
          { period: "monthly", languageScope: "all" },
          { period: "weekly", languageScope: "all" },
          { period: "weekly", languageScope: "python" },
          { period: "daily", languageScope: "rust" },
          { period: "daily", languageScope: "python" },
          { period: "daily", languageScope: "all" },
        ],
      },
    );

    const cycle1Ruff = await baseStore.getRepository("astral-sh/ruff");
    expect(cycle1Ruff?.activePlacementsCapturedAt).toBe(
      "2026-12-18T12:00:00.000Z",
    );
    expect(cycle1Ruff?.activePlacements).toEqual([
      { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 4 },
      {
        boardKey: "daily:python",
        period: "daily",
        languageScope: "python",
        rank: 1,
      },
      {
        boardKey: "daily:rust",
        period: "daily",
        languageScope: "rust",
        rank: 1,
      },
      {
        boardKey: "weekly:python",
        period: "weekly",
        languageScope: "python",
        rank: 2,
      },
      {
        boardKey: "monthly:all",
        period: "monthly",
        languageScope: "all",
        rank: 1,
      },
    ]);

    // Cycle 2: ruff only appears on weekly:python at rank #3 -> replaces prior placements completely
    failWeeklyAll = false;
    const cycle2Github: GitHubDataSource = {
      async fetchTrendingHtml() {
        return buildTrendingHtml([
          { owner: "other", name: "a", stars: 6000, gain: 500 },
          { owner: "other", name: "b", stars: 5500, gain: 400 },
          { owner: "astral-sh", name: "ruff", stars: 34500, gain: 300 },
        ]);
      },
      async fetchRepositoryMetadata() {
        return null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return null;
      },
    };

    await runSyncCycle(
      {
        github: cycle2Github,
        store,
        clock: createFixedClock("2026-12-19T00:00:00.000Z"),
      },
      {
        boards: [{ period: "weekly", languageScope: "python" }],
      },
    );

    const cycle2Ruff = await baseStore.getRepository("astral-sh/ruff");
    expect(cycle2Ruff?.activePlacementsCapturedAt).toBe(
      "2026-12-19T00:00:00.000Z",
    );
    expect(cycle2Ruff?.activePlacements).toEqual([
      {
        boardKey: "weekly:python",
        period: "weekly",
        languageScope: "python",
        rank: 3,
      },
    ]);
  });

  test("preserves prior activePlacements mid-cycle and skips overwriting or off-board wiping when daily:all fails in isolation", async () => {
    const store = createInMemoryRankingStore();

    // Cycle 1: both Repositories rank on daily:all (and astral-sh/ruff also ranks on weekly:python)
    await runSyncCycle(
      {
        github: {
          async fetchTrendingHtml(board) {
            if (makeBoardKey(board) === "daily:all") {
              return buildTrendingHtml([
                { owner: "astral-sh", name: "ruff", stars: 34000, gain: 300 },
                { owner: "daily", name: "only", stars: 9000, gain: 200 },
              ]);
            }
            return buildTrendingHtml([
              { owner: "astral-sh", name: "ruff", stars: 34000, gain: 1200 },
            ]);
          },
          async fetchRepositoryMetadata() {
            return null;
          },
          async fetchRepositoryReadmeExcerpt() {
            return null;
          },
        },
        store,
        clock: createFixedClock("2026-12-18T00:00:00.000Z"),
      },
      {
        boards: [
          { period: "weekly", languageScope: "python" },
          DAILY_ALL_BOARD,
        ],
      },
    );

    store.seedBookmarkedSlugs(["daily/only"]);

    // Cycle 2: 5 non-daily:all Boards succeed, daily:all fails in isolation (1/6 < 20% threshold)
    const midCyclePlacementsSnapshot: Array<{
      readonly capturedAt: string | undefined;
      readonly boardKeys: readonly BoardKey[];
    }> = [];
    const metadataFetchesForDailyOnly: string[] = [];

    const cycle2Result = await runSyncCycle(
      {
        github: {
          async fetchTrendingHtml(board) {
            const key = makeBoardKey(board);
            if (key === "daily:all") {
              const midCycleRuff = await store.getRepository("astral-sh/ruff");
              midCyclePlacementsSnapshot.push({
                capturedAt: midCycleRuff?.activePlacementsCapturedAt,
                boardKeys: (midCycleRuff?.activePlacements ?? []).map(
                  (placement) => placement.boardKey,
                ),
              });
              throw new Error("GitHub Trending 503 on daily:all");
            }
            return buildTrendingHtml([
              { owner: "astral-sh", name: "ruff", stars: 34200, gain: 150 },
            ]);
          },
          async fetchRepositoryMetadata(owner, name) {
            if (`${owner}/${name}` === "daily/only") {
              metadataFetchesForDailyOnly.push(`${owner}/${name}`);
            }
            return null;
          },
          async fetchRepositoryReadmeExcerpt() {
            return null;
          },
        },
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      {
        boards: [
          { period: "daily", languageScope: "python" },
          { period: "weekly", languageScope: "python" },
          { period: "monthly", languageScope: "python" },
          { period: "daily", languageScope: "rust" },
          { period: "weekly", languageScope: "rust" },
          DAILY_ALL_BOARD,
        ],
      },
    );

    expect(cycle2Result.exceededFailureThreshold).toBe(false);
    expect(cycle2Result.failedBoards.map((f) => f.boardKey)).toEqual([
      "daily:all",
    ]);
    expect(cycle2Result.refreshedBookmarkedRepositoryCount).toBe(0);

    // Mid-cycle before daily:all ran: prior Cycle 1 placements were NOT prematurely overwritten
    expect(midCyclePlacementsSnapshot).toEqual([
      {
        capturedAt: "2026-12-18T00:00:00.000Z",
        boardKeys: ["daily:all", "weekly:python"],
      },
    ]);

    // After isolated daily:all failure: Cycle 1 placements remain intact on both Repositories
    expect(await store.getRepository("astral-sh/ruff")).toMatchObject({
      activePlacementsCapturedAt: "2026-12-18T00:00:00.000Z",
      activePlacements: [
        { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 1 },
        {
          boardKey: "weekly:python",
          period: "weekly",
          languageScope: "python",
          rank: 1,
        },
      ],
    });
    expect(metadataFetchesForDailyOnly).toEqual([]);
    expect(await store.getRepository("daily/only")).toMatchObject({
      activePlacementsCapturedAt: "2026-12-18T00:00:00.000Z",
      activePlacements: [
        { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 2 },
      ],
    });
  });

  test("refreshes off-board bookmarked Repositories stalest-first within quota, excludes on-board Repositories, clears stale activePlacements, and preserves Trajectory", async () => {
    const store = createInMemoryRankingStore();

    await store.upsertRepository({
      slug: "stale/oldest",
      owner: "stale",
      name: "oldest",
      url: "https://github.com/stale/oldest",
      description: "Oldest bookmarked Repository",
      primaryLanguage: "Go",
      totalStars: 1000,
      forks: 80,
      openIssues: 12,
      isArchived: false,
      license: "MIT",
      topics: ["cli"],
      createdAt: "2025-01-01T00:00:00.000Z",
      pushedAt: "2026-12-09T00:00:00.000Z",
      homepage: "https://oldest.example.com",
      brief: null,
      latestRankedAt: "2026-12-10T00:00:00.000Z",
      activePlacements: [
        { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 2 },
      ],
      activePlacementsCapturedAt: "2026-12-10T00:00:00.000Z",
      trajectory: [
        { dateKey: "2026-12-10", bestRank: 2, totalStars: 1000 },
      ],
      updatedAt: "2026-12-10T00:00:00.000Z",
    });

    await store.upsertRepository({
      slug: "stale/middle",
      owner: "stale",
      name: "middle",
      url: "https://github.com/stale/middle",
      description: "Middle bookmarked Repository",
      primaryLanguage: "Rust",
      totalStars: 5000,
      forks: 200,
      license: "Apache-2.0",
      topics: ["rust"],
      pushedAt: "2026-12-13T00:00:00.000Z",
      brief: null,
      latestRankedAt: "2026-12-14T00:00:00.000Z",
      activePlacements: [
        {
          boardKey: "weekly:rust",
          period: "weekly",
          languageScope: "rust",
          rank: 1,
        },
      ],
      activePlacementsCapturedAt: "2026-12-14T00:00:00.000Z",
      trajectory: [
        { dateKey: "2026-12-14", bestRank: 1, totalStars: 5000, isDailyRank: false },
      ],
      updatedAt: "2026-12-14T00:00:00.000Z",
    });

    await store.upsertRepository({
      slug: "stale/recent",
      owner: "stale",
      name: "recent",
      url: "https://github.com/stale/recent",
      description: "Most recently updated off-board Repository",
      primaryLanguage: "TypeScript",
      totalStars: 9000,
      forks: 300,
      license: "MIT",
      topics: ["ts"],
      brief: null,
      latestRankedAt: "2026-12-17T00:00:00.000Z",
      activePlacements: [
        {
          boardKey: "daily:typescript",
          period: "daily",
          languageScope: "typescript",
          rank: 5,
        },
      ],
      activePlacementsCapturedAt: "2026-12-17T00:00:00.000Z",
      trajectory: [
        { dateKey: "2026-12-17", bestRank: 5, totalStars: 9000 },
      ],
      updatedAt: "2026-12-17T00:00:00.000Z",
    });

    // Includes on-board Repository with different casing, duplicate slug, and missing Repository
    store.seedBookmarkedSlugs([
      "Vercel/Next.js",
      "stale/recent",
      "stale/oldest",
      "STALE/OLDEST",
      "stale/middle",
      "missing/repository",
    ]);

    const metadataCalls: string[] = [];
    const html = buildTrendingHtml([
      {
        owner: "vercel",
        name: "next.js",
        stars: 130000,
        gain: 500,
        language: "TypeScript",
      },
    ]);

    const metadataBySlug: Record<string, GitHubRepositoryMetadata> = {
      "vercel/next.js": {
        description: "The React Framework",
        primaryLanguage: "TypeScript",
        totalStars: 130100,
        forks: 28000,
        openIssues: 2500,
        isArchived: false,
        license: "MIT",
        topics: ["react"],
      },
      "stale/oldest": {
        description: "Oldest bookmarked Repository",
        primaryLanguage: "Go",
        totalStars: 1450,
        forks: 115,
        openIssues: 24,
        isArchived: true,
        license: "MIT",
        topics: ["cli"],
        pushedAt: "2026-12-18T06:00:00.000Z",
      },
      "stale/middle": {
        description: "Middle bookmarked Repository",
        primaryLanguage: "Rust",
        totalStars: 5820,
        forks: 260,
        openIssues: 0,
        isArchived: false,
        license: "Apache-2.0",
        topics: ["rust"],
        pushedAt: "2026-12-18T08:30:00.000Z",
      },
      "stale/recent": {
        description: "Should not be fetched due to quota=2",
        primaryLanguage: "TypeScript",
        totalStars: 9999,
        forks: 350,
        openIssues: 10,
        isArchived: false,
        license: "MIT",
        topics: ["ts"],
      },
    };

    const github: GitHubDataSource = {
      async fetchTrendingHtml() {
        return html;
      },
      async fetchRepositoryMetadata(owner, name) {
        const slug = `${owner}/${name}`;
        metadataCalls.push(slug);
        return metadataBySlug[slug] ?? null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return null;
      },
    };

    const result = await runSyncCycle(
      {
        github,
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      {
        boards: [DAILY_ALL_BOARD],
        maxBookmarkRefreshesPerCycle: 2,
      },
    );

    expect(result.exceededFailureThreshold).toBe(false);
    expect(result.refreshedBookmarkedRepositoryCount).toBe(2);
    // On-board Repository fetched once; stalest 2 off-board Repositories fetched; stale/recent skipped by quota
    expect(metadataCalls).toEqual([
      "vercel/next.js",
      "stale/oldest",
      "stale/middle",
    ]);

    // On-board Repository retains its fresh activePlacements
    expect(await store.getRepository("vercel/next.js")).toMatchObject({
      totalStars: 130100,
      activePlacements: [
        { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 1 },
      ],
      activePlacementsCapturedAt: "2026-12-18T12:00:00.000Z",
    });

    // Stalest off-board Repositories updated with fresh stats/health, cleared activePlacements, and untouched Trajectory & latestRankedAt
    expect(await store.getRepository("stale/oldest")).toMatchObject({
      totalStars: 1450,
      forks: 115,
      openIssues: 24,
      isArchived: true,
      pushedAt: "2026-12-18T06:00:00.000Z",
      activePlacements: [],
      activePlacementsCapturedAt: "2026-12-10T00:00:00.000Z",
      latestRankedAt: "2026-12-10T00:00:00.000Z",
      trajectory: [
        { dateKey: "2026-12-10", bestRank: 2, totalStars: 1000 },
      ],
      updatedAt: "2026-12-18T12:00:00.000Z",
    });

    expect(await store.getRepository("stale/middle")).toMatchObject({
      totalStars: 5820,
      forks: 260,
      openIssues: 0,
      isArchived: false,
      pushedAt: "2026-12-18T08:30:00.000Z",
      activePlacements: [],
      activePlacementsCapturedAt: "2026-12-14T00:00:00.000Z",
      latestRankedAt: "2026-12-14T00:00:00.000Z",
      trajectory: [
        { dateKey: "2026-12-14", bestRank: 1, totalStars: 5000, isDailyRank: false },
      ],
      updatedAt: "2026-12-18T12:00:00.000Z",
    });

    // Third off-board Repository stayed untouched because quota was 2
    expect(await store.getRepository("stale/recent")).toMatchObject({
      totalStars: 9000,
      updatedAt: "2026-12-17T00:00:00.000Z",
    });
  });

  test("tolerates individual GitHub failures during off-board Bookmark refresh, rotates 404 Repositories out of queue head, respects zero quota, and skips pass when Board sync exceeds failure threshold", async () => {
    const store = createInMemoryRankingStore();

    for (const [slug, updatedAt] of [
      ["offboard/throws", "2026-12-10T00:00:00.000Z"],
      ["offboard/deleted", "2026-12-11T00:00:00.000Z"],
      ["offboard/healthy", "2026-12-12T00:00:00.000Z"],
    ] as const) {
      const [owner, name] = slug.split("/") as [string, string];
      await store.upsertRepository({
        slug,
        owner,
        name,
        url: `https://github.com/${slug}`,
        description: null,
        primaryLanguage: "Python",
        totalStars: 500,
        forks: 20,
        license: "MIT",
        topics: [],
        brief: null,
        activePlacements: [
          { boardKey: "daily:all", period: "daily", languageScope: "all", rank: 10 },
        ],
        activePlacementsCapturedAt: updatedAt,
        trajectory: [{ dateKey: "2026-12-10", bestRank: 10, totalStars: 500 }],
        updatedAt,
      });
    }

    store.seedBookmarkedSlugs([
      "offboard/throws",
      "offboard/deleted",
      "offboard/healthy",
    ]);

    const boardHtml = buildTrendingHtml([
      { owner: "active", name: "repository", stars: 2000, gain: 100 },
    ]);

    const github: GitHubDataSource = {
      async fetchTrendingHtml() {
        return boardHtml;
      },
      async fetchRepositoryMetadata(owner, name) {
        const slug = `${owner}/${name}`;
        if (slug === "offboard/throws") {
          throw new Error("GitHub REST 503");
        }
        if (slug === "offboard/deleted") {
          return null;
        }
        if (slug === "offboard/healthy") {
          return {
            description: null,
            primaryLanguage: "Python",
            totalStars: 777,
            forks: 33,
            openIssues: 5,
            isArchived: false,
            license: "MIT",
            topics: [],
            pushedAt: "2026-12-18T11:00:00.000Z",
          };
        }
        return null;
      },
      async fetchRepositoryReadmeExcerpt() {
        return null;
      },
    };

    // Quota 0 disables off-board refresh completely
    const zeroQuotaResult = await runSyncCycle(
      {
        github,
        store,
        clock: createFixedClock("2026-12-18T11:30:00.000Z"),
      },
      {
        boards: [DAILY_ALL_BOARD],
        maxBookmarkRefreshesPerCycle: 0,
      },
    );
    expect(zeroQuotaResult.refreshedBookmarkedRepositoryCount).toBe(0);
    expect((await store.getRepository("offboard/healthy"))?.totalStars).toBe(500);

    // Outage (failed Board exceeding threshold) skips off-board pass so placements are not falsely wiped
    const outageResult = await runSyncCycle(
      {
        github: {
          ...github,
          async fetchTrendingHtml() {
            throw new Error("GitHub Trending 500");
          },
        },
        store,
        clock: createFixedClock("2026-12-18T11:45:00.000Z"),
      },
      {
        boards: [DAILY_ALL_BOARD],
      },
    );
    expect(outageResult.exceededFailureThreshold).toBe(true);
    expect(outageResult.refreshedBookmarkedRepositoryCount).toBe(0);
    expect((await store.getRepository("offboard/healthy"))?.activePlacements).toHaveLength(1);

    // Normal cycle tolerates thrown error + 404 null and still refreshes healthy off-board Repository
    const healthyResult = await runSyncCycle(
      {
        github,
        store,
        clock: createFixedClock("2026-12-18T12:00:00.000Z"),
      },
      {
        boards: [DAILY_ALL_BOARD],
      },
    );

    expect(healthyResult.exceededFailureThreshold).toBe(false);
    expect(healthyResult.refreshedBookmarkedRepositoryCount).toBe(1);
    // Transient 503 preserves updatedAt so it retries next cycle
    expect(await store.getRepository("offboard/throws")).toMatchObject({
      totalStars: 500,
      updatedAt: "2026-12-10T00:00:00.000Z",
    });
    // Permanent 404 advances updatedAt and clears stale activePlacements without modifying stars or Trajectory
    expect(await store.getRepository("offboard/deleted")).toMatchObject({
      totalStars: 500,
      activePlacements: [],
      trajectory: [{ dateKey: "2026-12-10", bestRank: 10, totalStars: 500 }],
      updatedAt: "2026-12-18T12:00:00.000Z",
    });
    expect(await store.getRepository("offboard/healthy")).toMatchObject({
      totalStars: 777,
      forks: 33,
      openIssues: 5,
      isArchived: false,
      pushedAt: "2026-12-18T11:00:00.000Z",
      activePlacements: [],
      trajectory: [{ dateKey: "2026-12-10", bestRank: 10, totalStars: 500 }],
      updatedAt: "2026-12-18T12:00:00.000Z",
    });
  });

  test("retries transient CloudBase timeout errors with exponential backoff and fails fast on permanent errors", async () => {
    const socketTimeout = Object.assign(new Error("request timeout"), {
      code: "ESOCKETTIMEDOUT",
    });
    expect(isTransientCloudBaseError(socketTimeout)).toBe(true);
    expect(isTransientCloudBaseError(new Error("socket hang up"))).toBe(true);
    expect(isTransientCloudBaseError(new Error("PERMISSION_DENIED"))).toBe(
      false,
    );

    const delays: number[] = [];
    let attempts = 0;
    const value = await withCloudBaseRetry(
      "upsertRepository(test)",
      async () => {
        attempts += 1;
        if (attempts < 3) {
          throw socketTimeout;
        }
        return "ok";
      },
      {
        maxAttempts: 3,
        baseDelayMs: 50,
        sleep: async (ms) => {
          delays.push(ms);
        },
      },
    );
    expect(value).toBe("ok");
    expect(attempts).toBe(3);
    expect(delays).toEqual([50, 150]);

    let permanentAttempts = 0;
    await expect(
      withCloudBaseRetry(
        "upsertRepository(perm)",
        async () => {
          permanentAttempts += 1;
          throw new Error("PERMISSION_DENIED");
        },
        {
          maxAttempts: 3,
          sleep: async () => {},
        },
      ),
    ).rejects.toThrow("PERMISSION_DENIED");
    expect(permanentAttempts).toBe(1);
  });

  test("isolates per-repository failures during persistCycleActivePlacements without aborting the cycle or off-board bookmark refresh", async () => {
    const baseStore = createInMemoryRankingStore();
    await baseStore.upsertRepository({
      slug: "offboard/saved",
      owner: "offboard",
      name: "saved",
      url: "https://github.com/offboard/saved",
      description: "Saved repo",
      primaryLanguage: "TypeScript",
      totalStars: 100,
      forks: 10,
      license: "MIT",
      topics: [],
      brief: null,
      latestPeriodGains: { daily: 5 },
      trajectory: [{ dateKey: "2026-12-20", bestRank: 12, totalStars: 100 }],
      latestRankedAt: "2026-12-20T12:00:00.000Z",
      updatedAt: "2026-12-20T12:00:00.000Z",
    });
    baseStore.seedBookmarkedSlugs(["offboard/saved"]);

    const store: RankingStore = {
      ...baseStore,
      async upsertRepository(repository) {
        if (
          repository.slug === "owner/fail-placement" &&
          repository.activePlacementsCapturedAt === "2026-12-26T12:00:00.000Z"
        ) {
          throw new Error("request timeout");
        }
        await baseStore.upsertRepository(repository);
      },
    };

    const html = buildTrendingHtml([
      { owner: "owner", name: "fail-placement", stars: 500, gain: 100 },
      { owner: "owner", name: "ok-placement", stars: 400, gain: 80 },
    ]);
    const baseGithub = createStubGitHubDataSource(html);
    const github: GitHubDataSource = {
      ...baseGithub,
      async fetchRepositoryMetadata(owner, name) {
        if (owner === "offboard" && name === "saved") {
          return {
            description: "Saved repo",
            primaryLanguage: "TypeScript",
            totalStars: 150,
            forks: 15,
            license: "MIT",
            topics: [],
          };
        }
        return baseGithub.fetchRepositoryMetadata(owner, name);
      },
    };

    const result = await runSyncCycle(
      {
        github,
        store,
        clock: createFixedClock("2026-12-26T12:00:00.000Z"),
      },
      { boards: [DAILY_ALL_BOARD] },
    );

    expect(result.exceededFailureThreshold).toBe(false);
    expect(result.syncedBoards).toHaveLength(1);
    expect(result.activePlacementFailures).toEqual([
      { slug: "owner/fail-placement", reason: "request timeout" },
    ]);
    expect(result.refreshedBookmarkedRepositoryCount).toBe(1);
    expect(
      (await baseStore.getRepository("owner/ok-placement"))?.activePlacements,
    ).toEqual([
      {
        boardKey: "daily:all",
        period: "daily",
        languageScope: "all",
        rank: 2,
      },
    ]);
    expect(
      (await baseStore.getRepository("offboard/saved"))?.totalStars,
    ).toBe(150);
  });
});
