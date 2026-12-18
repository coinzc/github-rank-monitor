import {
  ALL_TRACKED_BOARDS,
  makeBoardKey,
  repositoryDocId,
  repositoryUrlFromSlug,
  type Board,
  type BoardKey,
  type BoardLatest,
  type LanguageScope,
  type Period,
  type RankEntry,
  type Repository,
} from "@github-rank-monitor/shared";
import type {
  Clock,
  GitHubDataSource,
  GitHubRepositoryMetadata,
  RankingStore,
} from "./ports.js";
import {
  parseTrendingHtml,
  type ParsedTrendingEntry,
} from "./trending-parser.js";

export interface SyncCycleDeps {
  readonly github: GitHubDataSource;
  readonly store: RankingStore;
  readonly clock: Clock;
}

export interface SyncCycleOptions {
  readonly boards?: readonly Board[];
}

export interface BoardSyncFailure {
  readonly boardKey: BoardKey;
  readonly period: Period;
  readonly languageScope: LanguageScope;
  readonly reason: string;
}

export interface SyncCycleResult {
  readonly capturedAt: string;
  readonly syncedBoards: readonly BoardLatest[];
  readonly failedBoards: readonly BoardSyncFailure[];
  readonly exceededFailureThreshold: boolean;
}

const MAX_CONSECUTIVE_FAILURES = 3;
const MAX_FAILURE_RATIO = 0.2;

interface CycleRepositoryContext {
  readonly capturedAt: string;
  readonly metadataCache: Map<string, GitHubRepositoryMetadata | null>;
  readonly upsertedRepositoryIds: Set<string>;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function resolveRepositoryMetadata(
  github: GitHubDataSource,
  cache: Map<string, GitHubRepositoryMetadata | null>,
  docId: string,
  owner: string,
  name: string,
): Promise<GitHubRepositoryMetadata | null> {
  if (cache.has(docId)) {
    return cache.get(docId) ?? null;
  }

  let metadata: GitHubRepositoryMetadata | null;
  try {
    metadata = await github.fetchRepositoryMetadata(owner, name);
  } catch {
    metadata = null;
  }

  cache.set(docId, metadata);
  return metadata;
}

async function enrichAndUpsertRepository(
  deps: SyncCycleDeps,
  context: CycleRepositoryContext,
  parsed: ParsedTrendingEntry,
): Promise<RankEntry> {
  const docId = repositoryDocId(parsed.slug);
  const metadata = await resolveRepositoryMetadata(
    deps.github,
    context.metadataCache,
    docId,
    parsed.owner,
    parsed.name,
  );

  const description = metadata ? metadata.description : parsed.description;
  const primaryLanguage = metadata?.primaryLanguage ?? parsed.primaryLanguage;
  const totalStars = metadata?.totalStars ?? parsed.totalStars;
  const forks = metadata?.forks ?? parsed.forks;

  if (!context.upsertedRepositoryIds.has(docId)) {
    const existing =
      metadata === null ? await deps.store.getRepository(parsed.slug) : null;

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
      updatedAt: context.capturedAt,
    };

    await deps.store.upsertRepository(repository);
    context.upsertedRepositoryIds.add(docId);
  }

  return {
    rank: parsed.rank,
    slug: parsed.slug,
    owner: parsed.owner,
    name: parsed.name,
    primaryLanguage,
    totalStars,
    starsGained: parsed.starsGained,
    description,
  };
}

async function syncSingleBoard(
  deps: SyncCycleDeps,
  context: CycleRepositoryContext,
  board: Board,
): Promise<BoardLatest> {
  const boardKey = makeBoardKey(board);
  const html = await deps.github.fetchTrendingHtml(board);
  const parsedEntries = parseTrendingHtml(html);

  if (parsedEntries.length === 0) {
    throw new Error(`Parsed no rank entries for board ${boardKey}`);
  }

  const rankEntries: RankEntry[] = [];
  for (const parsed of parsedEntries) {
    rankEntries.push(await enrichAndUpsertRepository(deps, context, parsed));
  }

  const boardLatest: BoardLatest = {
    boardKey,
    period: board.period,
    languageScope: board.languageScope,
    capturedAt: context.capturedAt,
    entries: rankEntries,
  };

  await deps.store.saveBoardLatest(boardLatest);
  return boardLatest;
}

export async function runSyncCycle(
  deps: SyncCycleDeps,
  options: SyncCycleOptions = {},
): Promise<SyncCycleResult> {
  const boards = options.boards ?? ALL_TRACKED_BOARDS;
  const capturedAt = deps.clock.now().toISOString();
  const syncedBoards: BoardLatest[] = [];
  const failedBoards: BoardSyncFailure[] = [];

  const repositoryContext: CycleRepositoryContext = {
    capturedAt,
    metadataCache: new Map<string, GitHubRepositoryMetadata | null>(),
    upsertedRepositoryIds: new Set<string>(),
  };

  let currentConsecutiveFailures = 0;
  let peakConsecutiveFailures = 0;

  for (const board of boards) {
    try {
      const boardLatest = await syncSingleBoard(deps, repositoryContext, board);
      syncedBoards.push(boardLatest);
      currentConsecutiveFailures = 0;
    } catch (error) {
      failedBoards.push({
        boardKey: makeBoardKey(board),
        period: board.period,
        languageScope: board.languageScope,
        reason: toErrorMessage(error),
      });
      currentConsecutiveFailures += 1;
      if (currentConsecutiveFailures > peakConsecutiveFailures) {
        peakConsecutiveFailures = currentConsecutiveFailures;
      }
    }
  }

  const failureRatio =
    boards.length > 0 ? failedBoards.length / boards.length : 0;
  const exceededFailureThreshold =
    failedBoards.length > 0 &&
    (peakConsecutiveFailures >= MAX_CONSECUTIVE_FAILURES ||
      failureRatio > MAX_FAILURE_RATIO);

  return {
    capturedAt,
    syncedBoards,
    failedBoards,
    exceededFailureThreshold,
  };
}
