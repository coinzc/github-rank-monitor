import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  makeBoardKey,
  type Board,
  type BoardKey,
  type BoardLatest,
  type Repository,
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

function createInMemoryRankingStore(): RankingStore {
  const boards = new Map<BoardKey, BoardLatest>();
  const repositories = new Map<string, Repository>();

  return {
    async saveBoardLatest(boardLatest) {
      boards.set(boardLatest.boardKey, boardLatest);
    },
    async getBoardLatest(boardKey) {
      return boards.get(boardKey) ?? null;
    },
    async upsertRepository(repository) {
      repositories.set(repository.slug, repository);
    },
    async getRepository(slug) {
      return repositories.get(slug) ?? null;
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

    await runSyncCycle({ github, store, clock });

    const boardLatest = await store.getBoardLatest(
      makeBoardKey("daily", "all"),
    );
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

    const nextRepo = await store.getRepository("vercel/next.js");
    expect(nextRepo).toEqual({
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

    const awesomeRepo = await store.getRepository("sindresorhus/awesome");
    expect(awesomeRepo).toEqual({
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

  test("falls back to Trending HTML data when GitHub REST metadata lookup fails for a Repository", async () => {
    const html = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();
    const github: GitHubDataSource = {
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
    const clock = createFixedClock("2026-12-18T14:00:00.000Z");

    await runSyncCycle({ github, store, clock });

    const boardLatest = await store.getBoardLatest("daily:all");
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
  });

  test("preserves existing board_latest and fails when Trending HTML parses to zero entries", async () => {
    const validHtml = loadFixture("trending-daily-all.html");
    const store = createInMemoryRankingStore();

    await runSyncCycle({
      github: createStubGitHubDataSource(validHtml),
      store,
      clock: createFixedClock("2026-12-18T12:00:00.000Z"),
    });

    await expect(
      runSyncCycle({
        github: createStubGitHubDataSource("<html><body>Unexpected page</body></html>"),
        store,
        clock: createFixedClock("2026-12-18T14:00:00.000Z"),
      }),
    ).rejects.toThrow(/no rank entries/i);

    const preserved = await store.getBoardLatest("daily:all");
    expect(preserved?.capturedAt).toBe("2026-12-18T12:00:00.000Z");
    expect(preserved?.entries).toHaveLength(3);
  });

  test("assigns contiguous ranks when a malformed row is skipped and overwrites idempotently on re-sync", async () => {
    const htmlWithMalformedRow = `
      <article class="Box-row"><h2><a>broken</a></h2></article>
      <article class="Box-row">
        <h2><a href="/owner-a/repo-a">owner-a / repo-a</a></h2>
        <p>First valid repo</p>
        <a href="/owner-a/repo-a/stargazers">1,000</a>
        <span class="float-sm-right">42 stars today</span>
      </article>
    `;
    const store = createInMemoryRankingStore();

    await runSyncCycle({
      github: createStubGitHubDataSource(htmlWithMalformedRow),
      store,
      clock: createFixedClock("2026-12-18T10:00:00.000Z"),
    });

    await runSyncCycle({
      github: createStubGitHubDataSource(htmlWithMalformedRow, {
        "owner-a/repo-a": {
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
    });

    const boardLatest = await store.getBoardLatest("daily:all");
    expect(boardLatest?.capturedAt).toBe("2026-12-18T12:00:00.000Z");
    expect(boardLatest?.entries).toEqual([
      {
        rank: 1,
        slug: "owner-a/repo-a",
        owner: "owner-a",
        name: "repo-a",
        primaryLanguage: "Go",
        totalStars: 1050,
        starsGained: 42,
        description: "Updated description",
      },
    ]);
  });
});
