import type { Brief, RepositorySlug } from "./index";

export const SEARCH_PAGE_SIZE = 20;
const MAX_SEARCH_PAGE_SIZE = 20;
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

function normalizeFragment(raw: string | null | undefined): string {
  if (!raw) {
    return "";
  }
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

function addNormalizedToken(
  target: Set<string>,
  raw: string | null | undefined,
): void {
  const normalized = normalizeFragment(raw);
  if (normalized.length > 0) {
    target.add(normalized);
  }
}

export function buildRepositorySearchIndex(
  input: RepositorySearchIndexInput,
): RepositorySearchIndex {
  const tokenSet = new Set<string>();
  const normalizedSlug = normalizeFragment(input.slug);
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

  const searchTokens = [...tokenSet];
  const briefLine = normalizeFragment(input.brief?.oneLinePositioning);
  const descriptionLine = normalizeFragment(input.description);

  const textParts = [
    ...searchTokens.filter((token) => token !== owner && token !== name),
    briefLine,
    descriptionLine,
  ].filter((part) => part.length > 0);

  return {
    searchText: textParts.join(" ").replace(/\s+/g, " ").trim(),
    searchTokens,
  };
}

export function normalizeSearchQuery(rawQuery: string): NormalizedSearchQuery {
  const truncated = rawQuery
    .trim()
    .slice(0, MAX_SEARCH_QUERY_LENGTH)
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
  if (!Number.isFinite(fetchedCount) || !Number.isFinite(pageSize)) {
    return false;
  }
  if (fetchedCount <= 0 || pageSize <= 0) {
    return false;
  }
  return fetchedCount >= Math.min(MAX_SEARCH_PAGE_SIZE, Math.floor(pageSize));
}
