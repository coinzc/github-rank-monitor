import type { Brief, RepositorySlug } from "./index";

export const SEARCH_PAGE_SIZE = 20;
export const MAX_RECENT_SEARCH_QUERIES = 8;
export const SEARCH_SORT_MODES = ["stars", "recentRanked"] as const;
export type SearchSortMode = (typeof SEARCH_SORT_MODES)[number];

export interface SearchSortModeDefinition {
  readonly mode: SearchSortMode;
  readonly label: string;
}

export const SEARCH_SORT_MODE_DEFINITIONS: readonly SearchSortModeDefinition[] =
  [
    { mode: "stars", label: "总 Star 最高" },
    { mode: "recentRanked", label: "最近上榜" },
  ];

export function isSearchSortMode(value: unknown): value is SearchSortMode {
  return value === "stars" || value === "recentRanked";
}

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

export interface HighlightedTextSegment {
  readonly text: string;
  readonly matched: boolean;
}

export interface HighlightedSlugSegments {
  readonly ownerSegments: readonly HighlightedTextSegment[];
  readonly nameSegments: readonly HighlightedTextSegment[];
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
  const highlightLines = (input.brief?.coreHighlights ?? [])
    .map((item) => normalizeFragment(item))
    .filter((item) => item.length > 0);
  const useCaseLines = (input.brief?.typicalUseCases ?? [])
    .map((item) => normalizeFragment(item))
    .filter((item) => item.length > 0);
  const descriptionLine = normalizeFragment(input.description);

  const textParts = [
    ...searchTokens.filter((token) => token !== owner && token !== name),
    briefLine,
    ...highlightLines,
    ...useCaseLines,
    descriptionLine,
  ].filter((part) => part.length > 0);

  return {
    searchText: textParts.join(" ").replace(/\s+/g, " ").trim(),
    searchTokens,
  };
}

const CJK_CHAR_RE = /[\u4e00-\u9fff]/;
const ASCII_ALNUM_RE = /[a-z0-9]/;
const CJK_CONNECTOR_RE = /[的与和及]/;

function splitRawSearchToken(rawToken: string): string[] {
  if (rawToken.length === 0) {
    return [];
  }

  // Pure ASCII identifiers ("c++", "c#", "next.js", "vercel/next.js") stay intact.
  const hasCjk = CJK_CHAR_RE.test(rawToken);
  if (!hasCjk) {
    return [rawToken];
  }

  // First split on common CJK connectors ("高并发的rust代理" -> ["高并发", "rust代理"]),
  // falling back to the raw token if it only consists of connector characters.
  const connectorParts = CJK_CONNECTOR_RE.test(rawToken)
    ? rawToken
        .split(CJK_CONNECTOR_RE)
        .map((sub) => sub.trim())
        .filter((sub) => sub.length > 0)
    : [rawToken];
  const baseParts = connectorParts.length > 0 ? connectorParts : [rawToken];

  // Then split across CJK <-> ASCII boundaries (e.g. "终端ai" -> ["终端", "ai"], "c++工具" -> ["c++", "工具"]).
  const expanded: string[] = [];
  for (const part of baseParts) {
    if (CJK_CHAR_RE.test(part) && ASCII_ALNUM_RE.test(part)) {
      const boundaryParts = part
        .replace(/([\u4e00-\u9fff])([a-z0-9])/g, "$1 $2")
        .replace(/([a-z0-9+#])([\u4e00-\u9fff])/g, "$1 $2")
        .split(/\s+/)
        .filter((sub) => sub.length > 0);
      expanded.push(...boundaryParts);
      continue;
    }
    expanded.push(part);
  }

  return expanded;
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
  for (const rawToken of truncated.split(/\s+/)) {
    for (const token of splitRawSearchToken(rawToken)) {
      if (token.length === 0 || seen.has(token)) {
        continue;
      }
      seen.add(token);
      uniqueTokens.push(token);
      if (uniqueTokens.length >= MAX_SEARCH_TOKENS) {
        break;
      }
    }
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

export function buildHighlightedTextSegments(
  text: string,
  rawQuery: string,
): HighlightedTextSegment[] {
  if (!text) {
    return [];
  }

  const parsed = normalizeSearchQuery(rawQuery);
  if (parsed.isEmpty) {
    return [{ text, matched: false }];
  }

  const patternsLongestFirst = [...parsed.tokens]
    .sort((left, right) => right.length - left.length)
    .map(escapeRegExp);
  const matcher = new RegExp(`(${patternsLongestFirst.join("|")})`, "gi");

  const segments: HighlightedTextSegment[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null = matcher.exec(text);

  while (match !== null) {
    const matchedText = match[0];
    const matchIndex = match.index;
    if (matchedText.length === 0) {
      matcher.lastIndex += 1;
      match = matcher.exec(text);
      continue;
    }

    if (matchIndex > cursor) {
      segments.push({
        text: text.slice(cursor, matchIndex),
        matched: false,
      });
    }

    const previous = segments[segments.length - 1];
    if (previous?.matched) {
      segments[segments.length - 1] = {
        text: previous.text + matchedText,
        matched: true,
      };
    } else {
      segments.push({
        text: matchedText,
        matched: true,
      });
    }

    cursor = matchIndex + matchedText.length;
    match = matcher.exec(text);
  }

  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      matched: false,
    });
  }

  return segments.length > 0 ? segments : [{ text, matched: false }];
}

export function buildHighlightedSlugSegments(
  owner: string,
  name: string,
  rawQuery: string,
): HighlightedSlugSegments {
  const fullSlug = `${owner}/${name}`;
  const fullSegments = buildHighlightedTextSegments(fullSlug, rawQuery);
  const slashIndex = owner.length;
  const ownerSegments: HighlightedTextSegment[] = [];
  const nameSegments: HighlightedTextSegment[] = [];

  let offset = 0;
  for (const segment of fullSegments) {
    const start = offset;
    const end = offset + segment.text.length;
    offset = end;

    if (end <= slashIndex) {
      ownerSegments.push(segment);
      continue;
    }

    if (start > slashIndex) {
      nameSegments.push(segment);
      continue;
    }

    const beforeSlash = segment.text.slice(0, slashIndex - start);
    if (beforeSlash.length > 0) {
      ownerSegments.push({ text: beforeSlash, matched: segment.matched });
    }

    const afterSlash = segment.text.slice(slashIndex - start + 1);
    if (afterSlash.length > 0) {
      nameSegments.push({ text: afterSlash, matched: segment.matched });
    }
  }

  return { ownerSegments, nameSegments };
}

function normalizeRecentQueryEntry(raw: unknown): string {
  if (typeof raw !== "string") {
    return "";
  }
  return raw.trim().replace(/\s+/g, " ").slice(0, MAX_SEARCH_QUERY_LENGTH).trim();
}

export function normalizeRecentSearchQueries(
  rawQueries: readonly unknown[],
  maxItems = MAX_RECENT_SEARCH_QUERIES,
): string[] {
  const safeMax = Number.isFinite(maxItems)
    ? Math.max(0, Math.floor(maxItems))
    : MAX_RECENT_SEARCH_QUERIES;
  if (safeMax === 0) {
    return [];
  }

  const normalized: string[] = [];
  const seenLower = new Set<string>();

  for (const raw of rawQueries) {
    const entry = normalizeRecentQueryEntry(raw);
    if (!entry) {
      continue;
    }
    const key = entry.toLowerCase();
    if (seenLower.has(key)) {
      continue;
    }
    seenLower.add(key);
    normalized.push(entry);
    if (normalized.length >= safeMax) {
      break;
    }
  }

  return normalized;
}

export function recordRecentSearchQuery(
  existingQueries: readonly string[],
  rawQuery: string,
  maxItems = MAX_RECENT_SEARCH_QUERIES,
): string[] {
  const entry = normalizeRecentQueryEntry(rawQuery);
  if (!entry) {
    return normalizeRecentSearchQueries(existingQueries, maxItems);
  }
  return normalizeRecentSearchQueries([entry, ...existingQueries], maxItems);
}
