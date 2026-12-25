import {
  COLLECTIONS,
  computeSearchPagination,
  hasMoreSearchResults,
  isSearchSortMode,
  normalizeRecentSearchQueries,
  normalizeSearchQuery,
  recordRecentSearchQuery,
  type Repository,
  type SearchSortMode,
} from "@github-rank-monitor/shared";
import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";

const RECENT_SEARCH_STORAGE_KEY = "star_radar_recent_searches_v1";

export interface SearchCollectedRepositoriesOptions {
  readonly sortBy?: SearchSortMode;
  readonly primaryLanguage?: string | null;
}

export interface RepositorySearchResult {
  readonly normalizedQuery: string;
  readonly repositories: Repository[];
  readonly hasMore: boolean;
}

export async function searchCollectedRepositories(
  rawQuery: string,
  pageIndex = 0,
  options: SearchCollectedRepositoriesOptions = {},
): Promise<RepositorySearchResult> {
  const parsed = normalizeSearchQuery(rawQuery);
  const primaryLanguage =
    typeof options.primaryLanguage === "string"
      ? options.primaryLanguage.trim()
      : "";

  if (parsed.isEmpty && !primaryLanguage) {
    return {
      normalizedQuery: "",
      repositories: [],
      hasMore: false,
    };
  }

  const sortBy: SearchSortMode = isSearchSortMode(options.sortBy)
    ? options.sortBy
    : "stars";

  const { offset, limit } = computeSearchPagination(
    pageIndex,
    CLOUDBASE_CLIENT_PAGE_LIMIT,
  );
  const db = wx.cloud.database();
  const _ = db.command;

  const clauses: Record<string, unknown>[] = parsed.escapedPatterns.map(
    (pattern) => ({
      searchText: db.RegExp({ regexp: pattern }),
    }),
  );
  if (primaryLanguage) {
    clauses.push({ primaryLanguage });
  }
  const condition = clauses.length === 1 ? clauses[0]! : _.and(clauses);
  const sortField = sortBy === "recentRanked" ? "latestRankedAt" : "totalStars";

  const response = await db
    .collection(COLLECTIONS.REPOSITORIES)
    .where(condition)
    .orderBy(sortField, "desc")
    .orderBy("_id", "asc")
    .skip(offset)
    .limit(limit)
    .get();

  const rawDocs = response.data as unknown as Repository[];
  const repositories = rawDocs.filter((repository) =>
    Boolean(repository?.slug),
  );

  return {
    normalizedQuery: parsed.normalizedQuery,
    repositories,
    hasMore: hasMoreSearchResults(rawDocs.length, limit),
  };
}

export function loadRecentSearchQueries(): string[] {
  try {
    const raw = wx.getStorageSync(RECENT_SEARCH_STORAGE_KEY);
    if (!Array.isArray(raw)) {
      return [];
    }
    return normalizeRecentSearchQueries(raw);
  } catch (error) {
    console.warn("Failed to load recent searches:", error);
    return [];
  }
}

export function saveRecentSearchQuery(rawQuery: string): string[] {
  const current = loadRecentSearchQueries();
  const next = recordRecentSearchQuery(current, rawQuery);
  try {
    wx.setStorageSync(RECENT_SEARCH_STORAGE_KEY, next);
  } catch (error) {
    console.warn("Failed to persist recent searches:", error);
  }
  return next;
}

export function clearRecentSearchQueries(): string[] {
  try {
    wx.removeStorageSync(RECENT_SEARCH_STORAGE_KEY);
  } catch (error) {
    console.warn("Failed to clear recent searches:", error);
  }
  return [];
}
