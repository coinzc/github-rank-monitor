import type {
  Board,
  BoardLatest,
  Repository,
  RepositorySlug,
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
}

export interface RankingStore {
  saveBoardLatest(boardLatest: BoardLatest): Promise<void>;
  upsertRepository(repository: Repository): Promise<void>;
  getRepository(slug: RepositorySlug): Promise<Repository | null>;
}

export interface Clock {
  now(): Date;
}
