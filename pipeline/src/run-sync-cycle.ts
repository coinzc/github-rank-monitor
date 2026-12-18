import {
  DAILY_ALL_BOARD,
  makeBoardKey,
  repositoryUrlFromSlug,
  type BoardLatest,
  type RankEntry,
  type Repository,
} from "@github-rank-monitor/shared";
import type { Clock, GitHubDataSource, RankingStore } from "./ports.js";
import { parseTrendingHtml } from "./trending-parser.js";

export interface SyncCycleDeps {
  readonly github: GitHubDataSource;
  readonly store: RankingStore;
  readonly clock: Clock;
}

export async function runSyncCycle(deps: SyncCycleDeps): Promise<BoardLatest> {
  const board = DAILY_ALL_BOARD;
  const boardKey = makeBoardKey(board);
  const capturedAt = deps.clock.now().toISOString();
  const html = await deps.github.fetchTrendingHtml(board);
  const parsedEntries = parseTrendingHtml(html);

  if (parsedEntries.length === 0) {
    throw new Error(`Parsed no rank entries for board ${boardKey}`);
  }

  const rankEntries: RankEntry[] = [];

  for (const parsed of parsedEntries) {
    let metadata = null;
    try {
      metadata = await deps.github.fetchRepositoryMetadata(
        parsed.owner,
        parsed.name,
      );
    } catch {
      metadata = null;
    }

    const existing =
      metadata === null ? await deps.store.getRepository(parsed.slug) : null;

    const description = metadata ? metadata.description : parsed.description;
    const primaryLanguage =
      metadata?.primaryLanguage ?? parsed.primaryLanguage;
    const totalStars = metadata?.totalStars ?? parsed.totalStars;
    const forks = metadata?.forks ?? parsed.forks;

    const repository: Repository = {
      slug: parsed.slug,
      owner: parsed.owner,
      name: parsed.name,
      url: repositoryUrlFromSlug(parsed.slug),
      description,
      primaryLanguage,
      totalStars,
      forks,
      license: metadata?.license ?? existing?.license ?? null,
      topics: metadata?.topics ?? existing?.topics ?? [],
      updatedAt: capturedAt,
    };

    await deps.store.upsertRepository(repository);

    rankEntries.push({
      rank: parsed.rank,
      slug: parsed.slug,
      owner: parsed.owner,
      name: parsed.name,
      primaryLanguage,
      totalStars,
      starsGained: parsed.starsGained,
      description,
    });
  }

  const boardLatest: BoardLatest = {
    boardKey,
    period: board.period,
    languageScope: board.languageScope,
    capturedAt,
    entries: rankEntries,
  };

  await deps.store.saveBoardLatest(boardLatest);
  return boardLatest;
}
