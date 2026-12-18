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
}

export interface RankingStore {
  saveBoardLatest(boardLatest: BoardLatest): Promise<void>;
  saveSnapshot(snapshot: Snapshot): Promise<void>;
  getLatestDailyArchiveInRange(
    boardKey: BoardKey,
    range: DateKeyRange,
  ): Promise<Snapshot | null>;
  listDailyArchives(boardKey: BoardKey): Promise<readonly Snapshot[]>;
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
