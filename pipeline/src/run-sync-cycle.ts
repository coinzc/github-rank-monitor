import {
  ALL_TRACKED_BOARDS,
  buildRepositorySearchIndex,
  computeRankMetrics,
  extractRecentTrajectoryStars,
  getBaselineDateRange,
  isBriefFresh,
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
import {
  DEFAULT_MAX_BOOKMARK_REFRESHES_PER_CYCLE,
  refreshOffBoardBookmarkedRepositories,
  resolveBookmarkRefreshQuota,
} from "./off-board-bookmark-refresh.js";
import type {
  BriefGenerationInput,
  BriefGenerator,
  Clock,
  GitHubDataSource,
  GitHubRepositoryMetadata,
  RankingStore,
} from "./ports.js";
import { mapWithConcurrency, resolveHealthSignals } from "./sync-helpers.js";
import {
  parseTrendingHtml,
  type ParsedTrendingEntry,
} from "./trending-parser.js";

export { DEFAULT_MAX_BOOKMARK_REFRESHES_PER_CYCLE };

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

export interface ActivePlacementFailure {
  readonly slug: RepositorySlug;
  readonly reason: string;
}

export interface SyncCycleResult {
  readonly capturedAt: string;
  readonly syncedBoards: readonly BoardLatest[];
  readonly failedBoards: readonly BoardSyncFailure[];
  readonly briefFailures: readonly BriefGenerationFailure[];
  readonly activePlacementFailures: readonly ActivePlacementFailure[];
  readonly refreshedBookmarkedRepositoryCount: number;
  readonly exceededFailureThreshold: boolean;
}

const MAX_CONSECUTIVE_FAILURES = 3;
const MAX_FAILURE_RATIO = 0.2;
const FINE_SNAPSHOT_RETENTION_DAYS = 7;
const README_EXCERPT_MAX_CHARS = 2000;
const MAX_CONSECUTIVE_BRIEF_FAILURES = 5;

interface RankedBoardPlacementRecord {
  readonly rank: number;
  readonly boardKey: BoardKey;
}

const MAX_RANK_ENTRY_TECH_TAGS = 3;

interface CycleRepositoryContext {
  readonly now: Date;
  readonly capturedAt: string;
  readonly dateKey: DateKey;
  readonly fineSnapshotCutoffDateKey: DateKey;
  readonly repositoryConcurrency: number;
  readonly maxBriefGenerationsPerCycle: number | null;
  readonly metadataCache: Map<string, GitHubRepositoryMetadata | null>;
  readonly repositoryCache: Map<string, Repository>;
  readonly bestDailyRankByDocId: Map<string, RankedBoardPlacementRecord>;
  readonly bestFallbackRankByDocId: Map<string, RankedBoardPlacementRecord>;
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
      ...(existing?.activePlacements !== undefined
        ? { activePlacements: existing.activePlacements }
        : {}),
      ...(existing?.activePlacementsCapturedAt
        ? { activePlacementsCapturedAt: existing.activePlacementsCapturedAt }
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

  const rawTags =
    cached.brief && cached.brief.technologyTags.length > 0
      ? cached.brief.technologyTags
      : cached.topics;
  const technologyTags: string[] = [];
  const seenTagKeys = new Set<string>();
  for (const tag of rawTags) {
    const trimmed = tag.trim();
    if (!trimmed) {
      continue;
    }
    const lower = trimmed.toLowerCase();
    if (seenTagKeys.has(lower)) {
      continue;
    }
    seenTagKeys.add(lower);
    technologyTags.push(trimmed);
    if (technologyTags.length >= MAX_RANK_ENTRY_TECH_TAGS) {
      break;
    }
  }

  const recentStars = extractRecentTrajectoryStars(
    cached.trajectory,
    context.dateKey,
    totalStars,
  );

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
    ...(technologyTags.length > 0 ? { technologyTags } : {}),
    ...(recentStars.length >= 2 ? { recentStars } : {}),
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

      const dailyRecord = context.bestDailyRankByDocId.get(docId);
      const fallbackRecord = context.bestFallbackRankByDocId.get(docId);
      const bestRecord = dailyRecord ?? fallbackRecord;
      const isDailyRank = dailyRecord !== undefined;

      const searchIndex = buildRepositorySearchIndex({
        slug: repository.slug,
        primaryLanguage: repository.primaryLanguage,
        description: repository.description,
        topics: repository.topics,
        brief: repository.brief,
      });

      const finalized: Repository = {
        ...repository,
        ...searchIndex,
        ...(bestRecord !== undefined
          ? {
              trajectory: upsertTrajectoryPoint(
                repository.trajectory,
                {
                  dateKey: context.dateKey,
                  bestRank: bestRecord.rank,
                  totalStars: repository.totalStars,
                  ...(isDailyRank ? {} : { isDailyRank: false }),
                  boardKey: bestRecord.boardKey,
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
    const prevRecord = rankMap.get(docId);
    if (
      prevRecord === undefined ||
      entry.rank < prevRecord.rank ||
      (entry.rank === prevRecord.rank && board.languageScope === "all")
    ) {
      rankMap.set(docId, { rank: entry.rank, boardKey });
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

async function persistCycleActivePlacements(
  deps: SyncCycleDeps,
  context: CycleRepositoryContext,
): Promise<ActivePlacementFailure[]> {
  const entries = Array.from(context.activePlacementsByDocId.entries());
  const failures: ActivePlacementFailure[] = [];
  await mapWithConcurrency(
    entries,
    context.repositoryConcurrency,
    async ([docId, placementsByBoard]) => {
      const repository = context.repositoryCache.get(docId);
      if (!repository) {
        return;
      }

      const updated: Repository = {
        ...repository,
        activePlacements: sortActiveBoardPlacements(
          Array.from(placementsByBoard.values()),
        ),
        activePlacementsCapturedAt: context.capturedAt,
      };
      try {
        await deps.store.upsertRepository(updated);
        context.repositoryCache.set(docId, updated);
      } catch (error) {
        failures.push({
          slug: repository.slug,
          reason: toErrorMessage(error),
        });
      }
    },
  );
  return failures;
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
    bestDailyRankByDocId: new Map<string, RankedBoardPlacementRecord>(),
    bestFallbackRankByDocId: new Map<string, RankedBoardPlacementRecord>(),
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

  const dailyAllRequested = boards.some(
    (board) => makeBoardKey(board) === "daily:all",
  );
  const dailyAllFailed = failedBoards.some(
    (failure) => failure.boardKey === "daily:all",
  );

  // Persist cycle-wide Active Placements only after all Boards complete (with daily:all
  // succeeding when requested) so clients never observe partial mid-cycle placements.
  const activePlacementFailures =
    syncedBoards.length > 0 && !(dailyAllRequested && dailyAllFailed)
      ? await persistCycleActivePlacements(deps, repositoryContext)
      : [];

  const shouldRefreshOffBoardBookmarks = !(
    boards.length > 0 &&
    (syncedBoards.length === 0 ||
      exceededFailureThreshold ||
      (dailyAllRequested && dailyAllFailed))
  );
  const refreshedBookmarkedRepositoryCount = shouldRefreshOffBoardBookmarks
    ? await refreshOffBoardBookmarkedRepositories(
        { github: deps.github, store: deps.store },
        {
          capturedAt,
          repositoryConcurrency: repositoryContext.repositoryConcurrency,
          onBoardDocIds: new Set(repositoryContext.activePlacementsByDocId.keys()),
          maxRefreshes: resolveBookmarkRefreshQuota(
            options.maxBookmarkRefreshesPerCycle,
          ),
        },
      )
    : 0;

  return {
    capturedAt,
    syncedBoards,
    failedBoards,
    briefFailures: repositoryContext.briefFailures,
    activePlacementFailures,
    refreshedBookmarkedRepositoryCount,
    exceededFailureThreshold,
  };
}
