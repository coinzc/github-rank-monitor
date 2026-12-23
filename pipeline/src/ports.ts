import type {
  Board,
  BoardKey,
  BoardLatest,
  Brief,
  DateKey,
  DateKeyRange,
  Repository,
  RepositorySlug,
  Snapshot,
} from "@github-rank-monitor/shared";

export interface GitHubRepositoryMetadata {
  readonly description: string | null;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly forks: number;
  readonly openIssues?: number;
  readonly isArchived?: boolean;
  readonly license: string | null;
  readonly topics: readonly string[];
  readonly createdAt?: string | null;
  readonly pushedAt?: string | null;
  readonly homepage?: string | null;
}

export interface GitHubDataSource {
  fetchTrendingHtml(board: Board): Promise<string>;
  fetchRepositoryMetadata(
    owner: string,
    name: string,
  ): Promise<GitHubRepositoryMetadata | null>;
  fetchRepositoryReadmeExcerpt(
    owner: string,
    name: string,
    maxChars: number,
  ): Promise<string | null>;
}

export interface BriefGenerationInput {
  readonly slug: RepositorySlug;
  readonly description: string | null;
  readonly primaryLanguage: string | null;
  readonly topics: readonly string[];
  readonly readmeExcerpt: string | null;
}

export type GeneratedBriefPayload = Omit<Brief, "generatedAt">;

export interface BriefGenerator {
  generateBrief(input: BriefGenerationInput): Promise<GeneratedBriefPayload>;
}

export interface RankingStore {
  saveBoardLatest(boardLatest: BoardLatest): Promise<void>;
  saveSnapshot(snapshot: Snapshot): Promise<void>;
  getLatestDailyArchiveInRange(
    boardKey: BoardKey,
    range: DateKeyRange,
  ): Promise<Snapshot | null>;
  deleteFineSnapshotsBefore(
    boardKey: BoardKey,
    cutoffDateKey: DateKey,
  ): Promise<void>;
  upsertRepository(repository: Repository): Promise<void>;
  getRepository(slug: RepositorySlug): Promise<Repository | null>;
  getRepositories(slugs: readonly RepositorySlug[]): Promise<Repository[]>;
  listDistinctBookmarkedSlugs(): Promise<RepositorySlug[]>;
}

export interface Clock {
  now(): Date;
}
