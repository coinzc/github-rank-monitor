import {
  ALL_TRACKED_BOARDS,
  buildRepositorySearchIndex,
  computeRankMetrics,
  getBaselineDateRange,
  isBriefFresh,
  isNonNegativeFiniteNumber,
  makeBoardKey,
  normalizeIsoTimestamp,
  repositoryDocId,
  repositoryUrlFromSlug,
  sanitizeHomepageUrl,
  shiftUtc8DateKey,
  sortActiveBoardPlacements,
  toUtc8DateKey,
  upsertTrajectoryPoint,
  type ActiveBoardPlacement,
  type BaseRankEntry,
  type Board,
  type BoardKey,
  type BoardLatest,
  type Brief,
  type DateKey,
  type LanguageScope,
  type Period,
  type PeriodAppearanceCounter,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { validateBriefPayload } from "./brief-validator.js";
import type {
  BriefGenerationInput,
  BriefGenerator,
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
  readonly briefGenerator?: BriefGenerator;
}

export interface BoardProgressEvent {
  readonly completedCount: number;
  readonly totalCount: number;
  readonly boardKey: BoardKey;
  readonly status: "synced" | "failed";
  readonly entryCount: number;
  readonly briefCount: number;
  readonly reason?: string;
}

export const DEFAULT_MAX_BOOKMARK_REFRESHES_PER_CYCLE = 150;

export interface SyncCycleOptions {
  readonly boards?: readonly Board[];
  readonly repositoryConcurrency?: number;
  readonly maxBriefGenerationsPerCycle?: number;
  readonly maxBookmarkRefreshesPerCycle?: number;
  readonly onBoardProgress?: (event: BoardProgressEvent) => void;
}

export interface BoardSyncFailure {
  readonly boardKey: BoardKey;
  readonly period: Period;
  readonly languageScope: LanguageScope;
  readonly reason: string;
}

export interface BriefGenerationFailure {
  readonly slug: RepositorySlug;
  readonly reason: string;
}

export interface SyncCycleResult {
  readonly capturedAt: string;
  readonly syncedBoards: readonly BoardLatest[];
  readonly failedBoards: readonly BoardSyncFailure[];
  readonly briefFailures: readonly BriefGenerationFailure[];
  readonly refreshedBookmarkCount: number;
  readonly exceededFailureThreshold: boolean;
}

const MAX_CONSECUTIVE_FAILURES = 3;
const MAX_FAILURE_RATIO = 0.2;
const FINE_SNAPSHOT_RETENTION_DAYS = 7;
const README_EXCERPT_MAX_CHARS = 2000;
const MAX_CONSECUTIVE_BRIEF_FAILURES = 5;

interface CycleRepositoryContext {
  readonly now: Date;
  readonly capturedAt: string;
  readonly dateKey: DateKey;
  readonly fineSnapshotCutoffDateKey: DateKey;
  readonly repositoryConcurrency: number;
  readonly maxBriefGenerationsPerCycle: number | null;
  readonly metadataCache: Map<string, GitHubRepositoryMetadata | null>;
  readonly repositoryCache: Map<string, Repository>;
  readonly bestDailyRankByDocId: Map<string, number>;
  readonly bestFallbackRankByDocId: Map<string, number>;
  readonly activePlacementsByDocId: Map<
    string,
    Map<BoardKey, ActiveBoardPlacement>
  >;
  readonly briefFailures: BriefGenerationFailure[];
  nonHomepageBriefGenerations: number;
  consecutiveBriefFailures: number;
}

interface ResolveBriefContext {
  readonly promptBase: Omit<BriefGenerationInput, "readmeExcerpt">;
  readonly owner: string;
  readonly name: string;
  readonly existingBrief: Brief | null;
  readonly isHomepageBoard: boolean;
}

async function mapWithConcurrency<TInput, TOutput>(
  items: readonly TInput[],
  concurrency: number,
  worker: (value: TInput, index: number) => Promise<TOutput>,
): Promise<TOutput[]> {
  if (items.length === 0) {
    return [];
  }
  const limit = Math.max(1, Math.min(Math.floor(concurrency), items.length));
  const results = new Array<TOutput>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex++;
      results[currentIndex] = await worker(items[currentIndex]!, currentIndex);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function resolveHealthSignals(
  metadata: GitHubRepositoryMetadata | null | undefined,
  existing: Pick<Repository, "openIssues" | "isArchived"> | null | undefined,
): { readonly openIssues?: number; readonly isArchived?: boolean } {
  const openIssues = isNonNegativeFiniteNumber(metadata?.openIssues)
    ? metadata.openIssues
    : isNonNegativeFiniteNumber(existing?.openIssues)
      ? existing.openIssues
      : undefined;
  const isArchived =
    typeof metadata?.isArchived === "boolean"
      ? metadata.isArchived
      : typeof existing?.isArchived === "boolean"
        ? existing.isArchived
        : undefined;
  return {
    ...(openIssues !== undefined ? { openIssues } : {}),
    ...(isArchived !== undefined ? { isArchived } : {}),
  };
}

function compareRepositoriesStalestFirst(
  left: Repository,
  right: Repository,
): number {
  const leftMs = Date.parse(left.updatedAt);
  const rightMs = Date.parse(right.updatedAt);
  const safeLeftMs = Number.isNaN(leftMs) ? Number.NEGATIVE_INFINITY : leftMs;
  const safeRightMs = Number.isNaN(rightMs)
    ? Number.NEGATIVE_INFINITY
    : rightMs;
  if (safeLeftMs !== safeRightMs) {
    return safeLeftMs - safeRightMs;
  }
  return repositoryDocId(left.slug).localeCompare(repositoryDocId(right.slug));
}

function resolveBookmarkRefreshQuota(rawQuota: number | undefined): number {
  if (rawQuota === undefined || !Number.isFinite(rawQuota)) {
    return DEFAULT_MAX_BOOKMARK_REFRESHES_PER_CYCLE;
  }
  return Math.max(0, Math.floor(rawQuota));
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

async function resolveBrief(
  deps: SyncCycleDeps,
  context: CycleRepositoryContext,
  input: ResolveBriefContext,
): Promise<Brief | null> {
  if (isBriefFresh(input.existingBrief, context.now)) {
    return input.existingBrief;
  }

  if (!deps.briefGenerator) {
    return input.existingBrief;
  }

  if (context.consecutiveBriefFailures >= MAX_CONSECUTIVE_BRIEF_FAILURES) {
    context.briefFailures.push({
      slug: input.promptBase.slug,
      reason: "Skipped after consecutive Brief generator failures",
    });
    return input.existingBrief;
  }

  if (
    !input.isHomepageBoard &&
    context.maxBriefGenerationsPerCycle !== null &&
    context.nonHomepageBriefGenerations >= context.maxBriefGenerationsPerCycle
  ) {
    return input.existingBrief;
  }
  if (!input.isHomepageBoard) {
    context.nonHomepageBriefGenerations += 1;
  }

  let readmeExcerpt: string | null;
  try {
    readmeExcerpt = await deps.github.fetchRepositoryReadmeExcerpt(
      input.owner,
      input.name,
      README_EXCERPT_MAX_CHARS,
    );
  } catch (error) {
    context.briefFailures.push({
      slug: input.promptBase.slug,
      reason: `README fetch failed: ${toErrorMessage(error)}`,
    });
    return input.existingBrief;
  }

  try {
    const rawPayload = await deps.briefGenerator.generateBrief({
      ...input.promptBase,
      readmeExcerpt,
    });
    const validated = validateBriefPayload(rawPayload);
    context.consecutiveBriefFailures = 0;
    return {
      ...validated,
      generatedAt: context.capturedAt,
    };
  } catch (error) {
    context.consecutiveBriefFailures += 1;
    context.briefFailures.push({
      slug: input.promptBase.slug,
      reason: toErrorMessage(error),
    });
    return input.existingBrief;
  }
}

async function resolveRepositoryRecord(
  deps: SyncCycleDeps,
  context: CycleRepositoryContext,
  parsed: ParsedTrendingEntry,
  isHomepageBoard: boolean,
): Promise<BaseRankEntry> {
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

  let cached = context.repositoryCache.get(docId);
  if (!cached) {
    const existing = await deps.store.getRepository(parsed.slug);
    const healthSignals = resolveHealthSignals(metadata, existing);
    const license = metadata?.license ?? existing?.license ?? null;
    const topics = metadata?.topics ?? existing?.topics ?? [];
    const createdAt =
      normalizeIsoTimestamp(metadata?.createdAt) ?? existing?.createdAt ?? null;
    const pushedAt =
      normalizeIsoTimestamp(metadata?.pushedAt) ?? existing?.pushedAt ?? null;
    const homepage =
      metadata && metadata.homepage !== undefined
        ? sanitizeHomepageUrl(metadata.homepage)
        : (existing?.homepage ?? null);
    const brief = await resolveBrief(deps, context, {
      promptBase: {
        slug: parsed.slug,
        description,
        primaryLanguage,
        topics,
      },
      owner: parsed.owner,
      name: parsed.name,
      existingBrief: existing?.brief ?? null,
      isHomepageBoard,
    });

    cached = {
      slug: parsed.slug,
      owner: parsed.owner,
      name: parsed.name,
      url: repositoryUrlFromSlug(parsed.slug),
      description,
      primaryLanguage,
      totalStars,
      forks,
      ...healthSignals,
      license,
      topics,
      createdAt,
      pushedAt,
      homepage,
      brief,
      ...(existing?.latestRankedAt
        ? { latestRankedAt: existing.latestRankedAt }
        : {}),
      ...(existing?.trajectory ? { trajectory: existing.trajectory } : {}),
      ...(existing?.periodAppearances
        ? { periodAppearances: existing.periodAppearances }
        : {}),
      updatedAt: context.capturedAt,
    };

    context.repositoryCache.set(docId, cached);
  } else if (isHomepageBoard && !isBriefFresh(cached.brief, context.now)) {
    const brief = await resolveBrief(deps, context, {
      promptBase: {
        slug: parsed.slug,
        description: cached.description,
        primaryLanguage: cached.primaryLanguage,
        topics: cached.topics,
      },
      owner: parsed.owner,
      name: parsed.name,
      existingBrief: cached.brief,
      isHomepageBoard: true,
    });
    if (brief !== cached.brief) {
      cached = { ...cached, brief };
      context.repositoryCache.set(docId, cached);
    }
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
    briefOneLine: cached.brief?.oneLinePositioning ?? null,
    createdAt: cached.createdAt ?? null,
  };
}

async function flushRepositoriesForBoard(
  deps: SyncCycleDeps,
  context: CycleRepositoryContext,
  docIds: readonly string[],
): Promise<void> {
  const uniqueDocIds = Array.from(new Set(docIds));
  await mapWithConcurrency(
    uniqueDocIds,
    context.repositoryConcurrency,
    async (docId) => {
      const repository = context.repositoryCache.get(docId);
      if (!repository) {
        return;
      }

      const dailyRank = context.bestDailyRankByDocId.get(docId);
      const fallbackRank = context.bestFallbackRankByDocId.get(docId);
      const bestRank = dailyRank ?? fallbackRank;
      const isDailyRank = dailyRank !== undefined;

      const searchIndex = buildRepositorySearchIndex({
        slug: repository.slug,
        primaryLanguage: repository.primaryLanguage,
        description: repository.description,
        topics: repository.topics,
        brief: repository.brief,
      });

      const placementsByBoard = context.activePlacementsByDocId.get(docId);
      const finalized: Repository = {
        ...repository,
        ...searchIndex,
        ...(placementsByBoard
          ? {
              activePlacements: sortActiveBoardPlacements(
                Array.from(placementsByBoard.values()),
              ),
              activePlacementsCapturedAt: context.capturedAt,
            }
          : {}),
        ...(bestRank !== undefined
          ? {
              trajectory: upsertTrajectoryPoint(
                repository.trajectory,
                {
                  dateKey: context.dateKey,
                  bestRank,
                  totalStars: repository.totalStars,
                  ...(isDailyRank ? {} : { isDailyRank: false }),
                },
                context.dateKey,
              ),
            }
          : {}),
      };

      context.repositoryCache.set(docId, finalized);
      await deps.store.upsertRepository(finalized);
    },
  );
}

async function syncSingleBoard(
  deps: SyncCycleDeps,
  context: CycleRepositoryContext,
  board: Board,
): Promise<BoardLatest> {
  const boardKey = makeBoardKey(board);
  const isHomepageBoard = boardKey === "daily:all";
  const html = await deps.github.fetchTrendingHtml(board);
  const parsedEntries = parseTrendingHtml(html);

  if (parsedEntries.length === 0) {
    throw new Error(`Parsed no rank entries for board ${boardKey}`);
  }

  const baseEntries = await mapWithConcurrency(
    parsedEntries,
    context.repositoryConcurrency,
    (parsed) => resolveRepositoryRecord(deps, context, parsed, isHomepageBoard),
  );

  const baselineRange = getBaselineDateRange(board.period, context.dateKey);
  const baselineSnapshot = await deps.store.getLatestDailyArchiveInRange(
    boardKey,
    baselineRange,
  );

  const priorAppearancesByDocId = new Map<string, PeriodAppearanceCounter>();
  if (board.period !== "daily") {
    for (const entry of baseEntries) {
      const docId = repositoryDocId(entry.slug);
      const cached = context.repositoryCache.get(docId);
      const prior = cached?.periodAppearances?.[boardKey];
      if (prior) {
        priorAppearancesByDocId.set(docId, prior);
      }
    }
  }

  const { entries, updatedAppearancesByDocId } = computeRankMetrics({
    period: board.period,
    dateKey: context.dateKey,
    entries: baseEntries,
    baselineSnapshot,
    priorAppearancesByDocId,
  });

  const boardLatest: BoardLatest = {
    boardKey,
    period: board.period,
    languageScope: board.languageScope,
    dateKey: context.dateKey,
    capturedAt: context.capturedAt,
    baselineDate: baselineSnapshot?.dateKey ?? null,
    isColdStart: baselineSnapshot === null,
    entries,
  };

  await deps.store.saveSnapshot({
    ...boardLatest,
    isDailyArchive: false,
  });
  await deps.store.saveSnapshot({
    ...boardLatest,
    isDailyArchive: true,
  });
  await deps.store.deleteFineSnapshotsBefore(
    boardKey,
    context.fineSnapshotCutoffDateKey,
  );
  await deps.store.saveBoardLatest(boardLatest);

  // Commit per-Repository trajectory, gains, and appearance mutations only after Board persistence succeeds.
  const rankMap =
    board.period === "daily"
      ? context.bestDailyRankByDocId
      : context.bestFallbackRankByDocId;

  const touchedDocIds: string[] = [];
  for (const entry of baseEntries) {
    const docId = repositoryDocId(entry.slug);
    const prevRank = rankMap.get(docId);
    if (prevRank === undefined || entry.rank < prevRank) {
      rankMap.set(docId, entry.rank);
    }

    let placementsByBoard = context.activePlacementsByDocId.get(docId);
    if (!placementsByBoard) {
      placementsByBoard = new Map<BoardKey, ActiveBoardPlacement>();
      context.activePlacementsByDocId.set(docId, placementsByBoard);
    }
    placementsByBoard.set(boardKey, {
      boardKey,
      period: board.period,
      languageScope: board.languageScope,
      rank: entry.rank,
    });

    const cached = context.repositoryCache.get(docId);
    if (!cached) {
      continue;
    }

    const updatedCounter = updatedAppearancesByDocId.get(docId);
    context.repositoryCache.set(docId, {
      ...cached,
      latestRankedAt: context.capturedAt,
      latestPeriodGains: {
        ...(cached.latestPeriodGains ?? {}),
        [board.period]: entry.starsGained,
      },
      ...(updatedCounter
        ? {
            periodAppearances: {
              ...(cached.periodAppearances ?? {}),
              [boardKey]: updatedCounter,
            },
          }
        : {}),
    });
    touchedDocIds.push(docId);
  }

  await flushRepositoriesForBoard(deps, context, touchedDocIds);

  return boardLatest;
}

async function refreshOffBoardBookmarkedRepositories(
  deps: SyncCycleDeps,
  context: CycleRepositoryContext,
  maxRefreshes: number,
): Promise<number> {
  if (maxRefreshes <= 0) {
    return 0;
  }

  let bookmarkedSlugs: RepositorySlug[];
  try {
    bookmarkedSlugs = await deps.store.listDistinctBookmarkedSlugs();
  } catch {
    return 0;
  }

  const candidateSlugsByDocId = new Map<string, RepositorySlug>();
  for (const slug of bookmarkedSlugs) {
    const docId = repositoryDocId(slug);
    if (
      context.activePlacementsByDocId.has(docId) ||
      candidateSlugsByDocId.has(docId)
    ) {
      continue;
    }
    candidateSlugsByDocId.set(docId, slug);
  }

  const candidateSlugs = Array.from(candidateSlugsByDocId.values());
  if (candidateSlugs.length === 0) {
    return 0;
  }

  const existingRecords = await mapWithConcurrency(
    candidateSlugs,
    context.repositoryConcurrency,
    async (slug) => {
      try {
        return await deps.store.getRepository(slug);
      } catch {
        return null;
      }
    },
  );

  const selectedRepositories = existingRecords
    .filter((repo): repo is Repository => repo !== null)
    .sort(compareRepositoriesStalestFirst)
    .slice(0, maxRefreshes);

  if (selectedRepositories.length === 0) {
    return 0;
  }

  const refreshOutcomes = await mapWithConcurrency(
    selectedRepositories,
    context.repositoryConcurrency,
    async (existing) => {
      try {
        const metadata = await deps.github.fetchRepositoryMetadata(
          existing.owner,
          existing.name,
        );
        if (!metadata) {
          return false;
        }

        const healthSignals = resolveHealthSignals(metadata, existing);
        const pushedAt =
          normalizeIsoTimestamp(metadata.pushedAt) ??
          existing.pushedAt ??
          null;

        const updated: Repository = {
          ...existing,
          totalStars: metadata.totalStars,
          forks: metadata.forks,
          ...healthSignals,
          pushedAt,
          activePlacements: [],
          updatedAt: context.capturedAt,
        };

        await deps.store.upsertRepository(updated);
        return true;
      } catch {
        return false;
      }
    },
  );

  return refreshOutcomes.filter(Boolean).length;
}

export async function runSyncCycle(
  deps: SyncCycleDeps,
  options: SyncCycleOptions = {},
): Promise<SyncCycleResult> {
  const requestedBoards = options.boards ?? ALL_TRACKED_BOARDS;
  // Process daily:all last so its board_latest.capturedAt advances only after other Boards complete.
  const boards = [
    ...requestedBoards.filter(
      (board) => makeBoardKey(board) !== "daily:all",
    ),
    ...requestedBoards.filter(
      (board) => makeBoardKey(board) === "daily:all",
    ),
  ];
  const now = deps.clock.now();
  const capturedAt = now.toISOString();
  const dateKey = toUtc8DateKey(now);
  const fineSnapshotCutoffDateKey = shiftUtc8DateKey(
    dateKey,
    -FINE_SNAPSHOT_RETENTION_DAYS,
  );

  const syncedBoards: BoardLatest[] = [];
  const failedBoards: BoardSyncFailure[] = [];

  const repositoryContext: CycleRepositoryContext = {
    now,
    capturedAt,
    dateKey,
    fineSnapshotCutoffDateKey,
    repositoryConcurrency: Math.max(1, options.repositoryConcurrency ?? 1),
    maxBriefGenerationsPerCycle:
      options.maxBriefGenerationsPerCycle !== undefined &&
      options.maxBriefGenerationsPerCycle >= 0
        ? options.maxBriefGenerationsPerCycle
        : null,
    metadataCache: new Map<string, GitHubRepositoryMetadata | null>(),
    repositoryCache: new Map<string, Repository>(),
    bestDailyRankByDocId: new Map<string, number>(),
    bestFallbackRankByDocId: new Map<string, number>(),
    activePlacementsByDocId: new Map<
      string,
      Map<BoardKey, ActiveBoardPlacement>
    >(),
    briefFailures: [],
    nonHomepageBriefGenerations: 0,
    consecutiveBriefFailures: 0,
  };

  let currentConsecutiveFailures = 0;
  let peakConsecutiveFailures = 0;

  for (let index = 0; index < boards.length; index += 1) {
    const board = boards[index]!;
    const boardKey = makeBoardKey(board);
    try {
      const boardLatest = await syncSingleBoard(deps, repositoryContext, board);
      syncedBoards.push(boardLatest);
      currentConsecutiveFailures = 0;
      options.onBoardProgress?.({
        completedCount: index + 1,
        totalCount: boards.length,
        boardKey,
        status: "synced",
        entryCount: boardLatest.entries.length,
        briefCount: boardLatest.entries.filter((entry) =>
          Boolean(entry.briefOneLine),
        ).length,
      });
    } catch (error) {
      const reason = toErrorMessage(error);
      failedBoards.push({
        boardKey,
        period: board.period,
        languageScope: board.languageScope,
        reason,
      });
      currentConsecutiveFailures += 1;
      if (currentConsecutiveFailures > peakConsecutiveFailures) {
        peakConsecutiveFailures = currentConsecutiveFailures;
      }
      options.onBoardProgress?.({
        completedCount: index + 1,
        totalCount: boards.length,
        boardKey,
        status: "failed",
        entryCount: 0,
        briefCount: 0,
        reason,
      });
    }
  }

  const failureRatio =
    boards.length > 0 ? failedBoards.length / boards.length : 0;
  const exceededFailureThreshold =
    failedBoards.length > 0 &&
    (peakConsecutiveFailures >= MAX_CONSECUTIVE_FAILURES ||
      failureRatio > MAX_FAILURE_RATIO);

  const shouldRefreshOffBoardBookmarks = !(
    boards.length > 0 &&
    (syncedBoards.length === 0 || exceededFailureThreshold)
  );
  const refreshedBookmarkCount = shouldRefreshOffBoardBookmarks
    ? await refreshOffBoardBookmarkedRepositories(
        deps,
        repositoryContext,
        resolveBookmarkRefreshQuota(options.maxBookmarkRefreshesPerCycle),
      )
    : 0;

  return {
    capturedAt,
    syncedBoards,
    failedBoards,
    briefFailures: repositoryContext.briefFailures,
    refreshedBookmarkCount,
    exceededFailureThreshold,
  };
}
