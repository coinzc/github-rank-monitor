import {
  COLLECTIONS,
  computeSearchPagination,
  hasMoreSearchResults,
  normalizeSearchQuery,
  type Repository,
} from "@github-rank-monitor/shared";
import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";

export interface RepositorySearchResult {
  readonly normalizedQuery: string;
  readonly repositories: Repository[];
  readonly hasMore: boolean;
}

export async function searchCollectedRepositories(
  rawQuery: string,
  pageIndex = 0,
): Promise<RepositorySearchResult> {
  const parsed = normalizeSearchQuery(rawQuery);
  if (parsed.isEmpty) {
    return {
      normalizedQuery: "",
      repositories: [],
      hasMore: false,
    };
  }

  const { offset, limit } = computeSearchPagination(
    pageIndex,
    CLOUDBASE_CLIENT_PAGE_LIMIT,
  );
  const db = wx.cloud.database();
  const _ = db.command;

  const clauses = parsed.escapedPatterns.map((pattern) => ({
    searchText: db.RegExp({ regexp: pattern }),
  }));
  const condition = clauses.length === 1 ? clauses[0]! : _.and(clauses);

  const response = await db
    .collection(COLLECTIONS.REPOSITORIES)
    .where(condition)
    .orderBy("totalStars", "desc")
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
