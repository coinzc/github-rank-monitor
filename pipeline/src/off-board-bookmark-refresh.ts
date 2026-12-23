import {
  normalizeIsoTimestamp,
  repositoryDocId,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import type { GitHubDataSource, RankingStore } from "./ports.js";
import { mapWithConcurrency, resolveHealthSignals } from "./sync-helpers.js";

export const DEFAULT_MAX_BOOKMARK_REFRESHES_PER_CYCLE = 150;

export interface OffBoardBookmarkRefreshDeps {
  readonly github: GitHubDataSource;
  readonly store: RankingStore;
}

export interface OffBoardBookmarkRefreshOptions {
  readonly capturedAt: string;
  readonly repositoryConcurrency: number;
  readonly onBoardDocIds: ReadonlySet<string>;
  readonly maxRefreshes: number;
}

export function resolveBookmarkRefreshQuota(
  rawQuota: number | undefined,
): number {
  if (rawQuota === undefined || !Number.isFinite(rawQuota)) {
    return DEFAULT_MAX_BOOKMARK_REFRESHES_PER_CYCLE;
  }
  return Math.max(0, Math.floor(rawQuota));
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

export async function refreshOffBoardBookmarkedRepositories(
  deps: OffBoardBookmarkRefreshDeps,
  options: OffBoardBookmarkRefreshOptions,
): Promise<number> {
  if (options.maxRefreshes <= 0) {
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
    if (options.onBoardDocIds.has(docId) || candidateSlugsByDocId.has(docId)) {
      continue;
    }
    candidateSlugsByDocId.set(docId, slug);
  }

  const candidateSlugs = Array.from(candidateSlugsByDocId.values());
  if (candidateSlugs.length === 0) {
    return 0;
  }

  let existingRecords: Repository[];
  try {
    existingRecords = await deps.store.getRepositories(candidateSlugs);
  } catch {
    return 0;
  }

  const selectedRepositories = [...existingRecords]
    .sort(compareRepositoriesStalestFirst)
    .slice(0, options.maxRefreshes);

  if (selectedRepositories.length === 0) {
    return 0;
  }

  const refreshOutcomes = await mapWithConcurrency(
    selectedRepositories,
    options.repositoryConcurrency,
    async (existing) => {
      try {
        const metadata = await deps.github.fetchRepositoryMetadata(
          existing.owner,
          existing.name,
        );

        if (!metadata) {
          // HTTP 404 (deleted or privatized Repository): rotate to back of stalest-first queue
          // and clear stale activePlacements so dead Repositories do not starve live Bookmarks.
          await deps.store.upsertRepository({
            ...existing,
            activePlacements: [],
            updatedAt: options.capturedAt,
          });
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
          updatedAt: options.capturedAt,
        };

        await deps.store.upsertRepository(updated);
        return true;
      } catch {
        // Transient network/API error: keep updatedAt untouched so it retries next cycle.
        return false;
      }
    },
  );

  return refreshOutcomes.filter(Boolean).length;
}
