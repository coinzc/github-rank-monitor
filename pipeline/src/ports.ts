import type {
  Board,
  BoardKey,
  BoardLatest,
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
  readonly license: string | null;
  readonly topics: readonly string[];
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

export interface GeneratedBriefPayload {
  readonly oneLinePositioning: string;
  readonly coreHighlights: readonly string[];
  readonly typicalUseCases: readonly string[];
  readonly technologyTags: readonly string[];
}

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
}

export interface Clock {
  now(): Date;
}
