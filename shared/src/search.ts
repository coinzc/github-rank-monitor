import type { Brief, RepositorySlug } from "./index";

export const SEARCH_PAGE_SIZE = 20;
const MAX_SEARCH_PAGE_SIZE = 30;
const MAX_SEARCH_TOKENS = 5;
const MAX_SEARCH_QUERY_LENGTH = 80;

export interface RepositorySearchIndexInput {
  readonly slug: RepositorySlug;
  readonly primaryLanguage: string | null;
  readonly description: string | null;
  readonly topics: readonly string[];
  readonly brief: Brief | null;
}

export interface RepositorySearchIndex {
  readonly searchText: string;
  readonly searchTokens: readonly string[];
}

export interface NormalizedSearchQuery {
  readonly normalizedQuery: string;
  readonly tokens: readonly string[];
  readonly escapedPatterns: readonly string[];
  readonly isEmpty: boolean;
}

export interface SearchPagination {
  readonly offset: number;
  readonly limit: number;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function addNormalizedToken(target: Set<string>, raw: string | null | undefined): void {
  if (!raw) {
    return;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized.length > 0) {
    target.add(normalized);
  }
}

export function buildRepositorySearchIndex(
  input: RepositorySearchIndexInput,
): RepositorySearchIndex {
  const tokenSet = new Set<string>();
  const normalizedSlug = input.slug.trim().toLowerCase();
  addNormalizedToken(tokenSet, normalizedSlug);

  const [owner, name] = normalizedSlug.split("/");
  addNormalizedToken(tokenSet, owner);
  addNormalizedToken(tokenSet, name);
  addNormalizedToken(tokenSet, input.primaryLanguage);

  for (const tag of input.brief?.technologyTags ?? []) {
    addNormalizedToken(tokenSet, tag);
  }
  for (const topic of input.topics) {
    addNormalizedToken(tokenSet, topic);
  }

  const textParts = [
    normalizedSlug,
    input.primaryLanguage?.trim().toLowerCase() ?? "",
    ...(input.brief?.technologyTags ?? []).map((tag) =>
      tag.trim().toLowerCase(),
    ),
    ...input.topics.map((topic) => topic.trim().toLowerCase()),
    input.brief?.oneLinePositioning.trim().toLowerCase() ?? "",
    input.description?.trim().toLowerCase() ?? "",
  ].filter((part) => part.length > 0);

  return {
    searchText: textParts.join(" ").replace(/\s+/g, " ").trim(),
    searchTokens: [...tokenSet],
  };
}

export function normalizeSearchQuery(rawQuery: string): NormalizedSearchQuery {
  const truncated = rawQuery
    .slice(0, MAX_SEARCH_QUERY_LENGTH)
    .trim()
    .toLowerCase();

  if (truncated.length === 0) {
    return {
      normalizedQuery: "",
      tokens: [],
      escapedPatterns: [],
      isEmpty: true,
    };
  }

  const uniqueTokens: string[] = [];
  const seen = new Set<string>();
  for (const token of truncated.split(/\s+/)) {
    if (token.length === 0 || seen.has(token)) {
      continue;
    }
    seen.add(token);
    uniqueTokens.push(token);
    if (uniqueTokens.length >= MAX_SEARCH_TOKENS) {
      break;
    }
  }

  return {
    normalizedQuery: uniqueTokens.join(" "),
    tokens: uniqueTokens,
    escapedPatterns: uniqueTokens.map(escapeRegExp),
    isEmpty: uniqueTokens.length === 0,
  };
}

export function computeSearchPagination(
  pageIndex: number,
  pageSize = SEARCH_PAGE_SIZE,
): SearchPagination {
  const safePageIndex = Number.isFinite(pageIndex)
    ? Math.max(0, Math.floor(pageIndex))
    : 0;
  const safePageSize = Number.isFinite(pageSize)
    ? Math.min(MAX_SEARCH_PAGE_SIZE, Math.max(1, Math.floor(pageSize)))
    : SEARCH_PAGE_SIZE;

  return {
    offset: safePageIndex * safePageSize,
    limit: safePageSize,
  };
}

export function hasMoreSearchResults(
  fetchedCount: number,
  pageSize = SEARCH_PAGE_SIZE,
): boolean {
  return fetchedCount >= pageSize;
}
