import type {
  Board,
  BoardKey,
  BoardLatest,
  Repository,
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
  getBoardLatest(boardKey: BoardKey): Promise<BoardLatest | null>;
  upsertRepository(repository: Repository): Promise<void>;
  getRepository(slug: string): Promise<Repository | null>;
}

export interface Clock {
  now(): Date;
}
