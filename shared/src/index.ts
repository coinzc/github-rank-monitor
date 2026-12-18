export const PERIODS = ["daily", "weekly", "monthly"] as const;

export type Period = (typeof PERIODS)[number];

export interface PeriodDefinition {
  readonly period: Period;
  readonly label: string;
  readonly gainUnitLabel: string;
}

export const PERIOD_DEFINITIONS: readonly PeriodDefinition[] = [
  { period: "daily", label: "日榜", gainUnitLabel: "今日" },
  { period: "weekly", label: "周榜", gainUnitLabel: "本周" },
  { period: "monthly", label: "月榜", gainUnitLabel: "本月" },
];

export const LANGUAGE_SCOPE_DEFINITIONS = [
  { scope: "all", label: "全部", githubTrendingSlug: "" },
  { scope: "python", label: "Python", githubTrendingSlug: "python" },
  { scope: "typescript", label: "TypeScript", githubTrendingSlug: "typescript" },
  { scope: "javascript", label: "JavaScript", githubTrendingSlug: "javascript" },
  { scope: "go", label: "Go", githubTrendingSlug: "go" },
  { scope: "rust", label: "Rust", githubTrendingSlug: "rust" },
  { scope: "java", label: "Java", githubTrendingSlug: "java" },
  { scope: "cpp", label: "C++", githubTrendingSlug: "c++" },
  { scope: "c", label: "C", githubTrendingSlug: "c" },
  { scope: "csharp", label: "C#", githubTrendingSlug: "c#" },
  { scope: "swift", label: "Swift", githubTrendingSlug: "swift" },
  { scope: "kotlin", label: "Kotlin", githubTrendingSlug: "kotlin" },
  { scope: "vue", label: "Vue", githubTrendingSlug: "vue" },
  { scope: "shell", label: "Shell", githubTrendingSlug: "shell" },
  { scope: "dart", label: "Dart", githubTrendingSlug: "dart" },
  { scope: "php", label: "PHP", githubTrendingSlug: "php" },
  { scope: "ruby", label: "Ruby", githubTrendingSlug: "ruby" },
  {
    scope: "jupyter-notebook",
    label: "Jupyter",
    githubTrendingSlug: "jupyter-notebook",
  },
] as const;

export type LanguageScopeDefinition =
  (typeof LANGUAGE_SCOPE_DEFINITIONS)[number];

export type LanguageScope = LanguageScopeDefinition["scope"];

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

export const ALL_TRACKED_BOARDS: readonly Board[] = PERIODS.flatMap((period) =>
  LANGUAGE_SCOPE_DEFINITIONS.map(({ scope }) => ({
    period,
    languageScope: scope,
  })),
);

const LANGUAGE_SCOPE_MAP: Readonly<
  Record<LanguageScope, LanguageScopeDefinition>
> = Object.fromEntries(
  LANGUAGE_SCOPE_DEFINITIONS.map((definition) => [definition.scope, definition]),
) as Record<LanguageScope, LanguageScopeDefinition>;

export function getLanguageScopeDefinition(
  scope: LanguageScope,
): LanguageScopeDefinition {
  return LANGUAGE_SCOPE_MAP[scope];
}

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
