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
  type Board,
  type BoardKey,
  type BoardLatest,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import type {
  Clock,
  GitHubDataSource,
  GitHubRepositoryMetadata,
  RankingStore,
} from "../src/ports.js";
import { runSyncCycle } from "../src/run-sync-cycle.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string): string {
  return readFileSync(resolve(__dirname, "fixtures", name), "utf8");
}

interface InMemoryRankingStore extends RankingStore {
  inspectBoardLatest(boardKey: BoardKey): BoardLatest | null;
  countRepositories(): number;
}

function createInMemoryRankingStore(): InMemoryRankingStore {
  const boards = new Map<BoardKey, BoardLatest>();
  const repositories = new Map<string, Repository>();

  return {
    async saveBoardLatest(boardLatest) {
      boards.set(boardLatest.boardKey, boardLatest);
    },
    async upsertRepository(repository) {
      repositories.set(repositoryDocId(repository.slug), repository);
    },
    async getRepository(slug: RepositorySlug) {
      return repositories.get(repositoryDocId(slug)) ?? null;
    },
    inspectBoardLatest(boardKey) {
      return boards.get(boardKey) ?? null;
    },
    countRepositories() {
      return repositories.size;
    },
  };
}

function createStubGitHubDataSource(
  html: string,
  metadataBySlug: Record<string, GitHubRepositoryMetadata | null> = {},
): GitHubDataSource {
  return {
    async fetchTrendingHtml(_board: Board) {
      return html;
    },
    async fetchRepositoryMetadata(owner: string, name: string) {
      return metadataBySlug[`${owner}/${name}`] ?? null;
    },
  };
}

function createFixedClock(isoTimestamp: string): Clock {
  return {
    now: () => new Date(isoTimestamp),
  };
}

describe("runSyncCycle", () => {
  test("syncs daily all-languages Board from Trending HTML fixture and GitHub metadata", async () => {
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
      capturedAt: "2026-12-18T12:00:00.000Z",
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
    expect(boardLatest?.entries[0]).toEqual({
      rank: 1,
      slug: "vercel/next.js",
      owner: "vercel",
      name: "next.js",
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
    expect(boardLatest?.entries).toEqual([
      {
        rank: 1,
        slug: "acme42/forks",
        owner: "acme42",
        name: "forks",
        primaryLanguage: null,
        totalStars: 2450,
        starsGained: 77,
        description: "A fork management toolkit",
      },
      {
        rank: 2,
        slug: "acme42/stargazers",
        owner: "acme42",
        name: "stargazers",
        primaryLanguage: null,
        totalStars: 512,
        starsGained: 18,
        description: null,
      },
    ]);

    const forksRepository = await store.getRepository("acme42/forks");
    expect(forksRepository?.forks).toBe(310);
  });

  test("overwrites idempotently when a Repository re-syncs with updated casing and metrics", async () => {
    const firstHtml = `
      <article class="Box-row">
        <h2><a href="/OwnerA/Tool">OwnerA / Tool</a></h2>
        <p>Initial description</p>
        <a href="/OwnerA/Tool/stargazers">1,000</a>
        <span class="float-sm-right">42 stars today</span>
      </article>
    `;
    const secondHtml = `
      <article class="Box-row">
        <h2><a href="/ownera/tool">ownera / tool</a></h2>
        <p>Initial description</p>
        <a href="/ownera/tool/stargazers">1,050</a>
        <span class="float-sm-right">60 stars today</span>
      </article>
    `;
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
    expect(boardLatest?.entries[0]).toEqual({
      rank: 1,
      slug: "ownera/tool",
      owner: "ownera",
      name: "tool",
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
    expect(weeklyPython?.entries[0]).toEqual({
      rank: 1,
      slug: "astral-sh/ruff",
      owner: "astral-sh",
      name: "ruff",
      primaryLanguage: "Rust",
      totalStars: 34250,
      starsGained: 2410,
      description: "Fast Python linter in Rust",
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
});
