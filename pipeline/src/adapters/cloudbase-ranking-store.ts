import cloudbase from "@cloudbase/node-sdk";
import {
  COLLECTIONS,
  repositoryDocId,
  type BoardLatest,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import type { RankingStore } from "../ports.js";

export interface CloudBaseStoreConfig {
  readonly envId: string;
  readonly secretId: string;
  readonly secretKey: string;
}

function stripDocId<T extends object>(doc: T & { _id?: unknown }): T {
  const { _id: _ignored, ...rest } = doc;
  return rest as T;
}

export function createCloudBaseRankingStore(
  config: CloudBaseStoreConfig,
): RankingStore {
  const app = cloudbase.init({
    env: config.envId,
    secretId: config.secretId,
    secretKey: config.secretKey,
  });
  const db = app.database();

  return {
    async saveBoardLatest(boardLatest: BoardLatest): Promise<void> {
      await db
        .collection(COLLECTIONS.BOARD_LATEST)
        .doc(boardLatest.boardKey)
        .set(boardLatest);
    },

    async upsertRepository(repository: Repository): Promise<void> {
      await db
        .collection(COLLECTIONS.REPOSITORIES)
        .doc(repositoryDocId(repository.slug))
        .set(repository);
    },

    async getRepository(slug: RepositorySlug): Promise<Repository | null> {
      const result = await db
        .collection(COLLECTIONS.REPOSITORIES)
        .where({ _id: repositoryDocId(slug) })
        .limit(1)
        .get();
      const doc = result.data[0] as
        | (Repository & { _id?: unknown })
        | undefined;
      return doc ? stripDocId(doc) : null;
    },
  };
}
