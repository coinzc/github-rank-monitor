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
import { parseTrendingHtml } from "./trending-parser.js";

export interface SyncCycleDeps {
  readonly github: GitHubDataSource;
  readonly store: RankingStore;
  readonly clock: Clock;
}

export interface SyncCycleOptions {
  readonly boards?: readonly Board[];
  readonly maxConsecutiveFailures?: number;
  readonly maxFailureRatio?: number;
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

const DEFAULT_MAX_CONSECUTIVE_FAILURES = 3;
const DEFAULT_MAX_FAILURE_RATIO = 0.2;

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export async function runSyncCycle(
  deps: SyncCycleDeps,
  options: SyncCycleOptions = {},
): Promise<SyncCycleResult> {
  const boards = options.boards ?? ALL_TRACKED_BOARDS;
  const maxConsecutiveFailures =
    options.maxConsecutiveFailures ?? DEFAULT_MAX_CONSECUTIVE_FAILURES;
  const maxFailureRatio =
    options.maxFailureRatio ?? DEFAULT_MAX_FAILURE_RATIO;

  const capturedAt = deps.clock.now().toISOString();
  const syncedBoards: BoardLatest[] = [];
  const failedBoards: BoardSyncFailure[] = [];

  const metadataCache = new Map<string, GitHubRepositoryMetadata | null>();
  const upsertedRepositoryIds = new Set<string>();

  let currentConsecutiveFailures = 0;
  let peakConsecutiveFailures = 0;

  for (const board of boards) {
    const boardKey = makeBoardKey(board);

    try {
      const html = await deps.github.fetchTrendingHtml(board);
      const parsedEntries = parseTrendingHtml(html);

      if (parsedEntries.length === 0) {
        throw new Error(`Parsed no rank entries for board ${boardKey}`);
      }

      const rankEntries: RankEntry[] = [];

      for (const parsed of parsedEntries) {
        const docId = repositoryDocId(parsed.slug);

        let metadata: GitHubRepositoryMetadata | null;
        if (metadataCache.has(docId)) {
          metadata = metadataCache.get(docId) ?? null;
        } else {
          try {
            metadata = await deps.github.fetchRepositoryMetadata(
              parsed.owner,
              parsed.name,
            );
          } catch {
            metadata = null;
          }
          metadataCache.set(docId, metadata);
        }

        const description = metadata ? metadata.description : parsed.description;
        const primaryLanguage =
          metadata?.primaryLanguage ?? parsed.primaryLanguage;
        const totalStars = metadata?.totalStars ?? parsed.totalStars;
        const forks = metadata?.forks ?? parsed.forks;

        if (!upsertedRepositoryIds.has(docId)) {
          const existing =
            metadata === null
              ? await deps.store.getRepository(parsed.slug)
              : null;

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
          upsertedRepositoryIds.add(docId);
        }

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
      syncedBoards.push(boardLatest);
      currentConsecutiveFailures = 0;
    } catch (error) {
      failedBoards.push({
        boardKey,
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
    (peakConsecutiveFailures >= maxConsecutiveFailures ||
      failureRatio > maxFailureRatio);

  return {
    capturedAt,
    syncedBoards,
    failedBoards,
    exceededFailureThreshold,
  };
}
