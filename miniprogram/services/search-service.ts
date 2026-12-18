import {
  COLLECTIONS,
  SEARCH_PAGE_SIZE,
  computeSearchPagination,
  hasMoreSearchResults,
  normalizeSearchQuery,
  type Repository,
} from "@github-rank-monitor/shared";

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
    SEARCH_PAGE_SIZE,
  );
  const db = wx.cloud.database();
  const _ = db.command;

  const condition =
    parsed.escapedPatterns.length === 1
      ? {
          searchText: db.RegExp({
            regexp: parsed.escapedPatterns[0]!,
            options: "i",
          }),
        }
      : _.and(
          parsed.escapedPatterns.map((pattern) => ({
            searchText: db.RegExp({
              regexp: pattern,
              options: "i",
            }),
          })),
        );

  const response = await db
    .collection(COLLECTIONS.REPOSITORIES)
    .where(condition)
    .orderBy("totalStars", "desc")
    .skip(offset)
    .limit(limit)
    .get();

  const repositories = (response.data as unknown as Repository[]).filter(
    (repository) => Boolean(repository?.slug),
  );

  return {
    normalizedQuery: parsed.normalizedQuery,
    repositories,
    hasMore: hasMoreSearchResults(repositories.length, limit),
  };
}
