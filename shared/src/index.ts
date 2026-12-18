export type Period = "daily" | "weekly" | "monthly";

export type LanguageScope = "all" | (string & {});

export type BoardKey = `${Period}:${LanguageScope}`;

export interface Board {
  readonly period: Period;
  readonly languageScope: LanguageScope;
}

export interface Repository {
  readonly slug: string;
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
  readonly slug: string;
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

export function makeBoardKey(
  period: Period,
  languageScope: LanguageScope,
): BoardKey {
  return `${period}:${languageScope}`;
}

export function normalizeRepositorySlug(owner: string, name: string): string {
  return `${owner.trim()}/${name.trim()}`;
}

export function repositoryUrlFromSlug(slug: string): string {
  return `https://github.com/${slug}`;
}
