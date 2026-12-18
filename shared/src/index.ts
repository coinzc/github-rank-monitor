export type Period = "daily" | "weekly" | "monthly";

export type LanguageScope = "all" | (string & {});

export type BoardKey = `${Period}:${LanguageScope}`;

export type RepositorySlug = `${string}/${string}`;

export const COLLECTIONS = {
  BOARD_LATEST: "board_latest",
  REPOSITORIES: "repositories",
} as const;

export interface Board {
  readonly period: Period;
  readonly languageScope: LanguageScope;
}

export interface Repository {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly url: string;
  readonly description: string | null;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly forks: number;
  readonly license: string | null;
  readonly topics: readonly string[];
  readonly updatedAt: string;
}

export interface RankEntry {
  readonly rank: number;
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly starsGained: number;
  readonly description: string | null;
}

export interface BoardLatest {
  readonly boardKey: BoardKey;
  readonly period: Period;
  readonly languageScope: LanguageScope;
  readonly capturedAt: string;
  readonly entries: readonly RankEntry[];
}

export const DAILY_ALL_BOARD: Board = {
  period: "daily",
  languageScope: "all",
};

export function makeBoardKey(board: Board): BoardKey {
  return `${board.period}:${board.languageScope}`;
}

export function normalizeRepositorySlug(
  owner: string,
  name: string,
): RepositorySlug {
  return `${owner.trim()}/${name.trim()}`;
}

export function repositoryDocId(slug: RepositorySlug): string {
  return slug.toLowerCase().replace("/", "__");
}

export function repositoryUrlFromSlug(slug: RepositorySlug): string {
  return `https://github.com/${slug}`;
}
