import cloudbase from "@cloudbase/node-sdk";
import {
  COLLECTIONS,
  repositoryDocId,
  snapshotDailyArchiveDocId,
  snapshotFineDocId,
  type BoardKey,
  type BoardLatest,
  type DateKey,
  type DateKeyRange,
  type Repository,
  type RepositorySlug,
  type Snapshot,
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
  const _ = db.command;

  return {
    async saveBoardLatest(boardLatest: BoardLatest): Promise<void> {
      await db
        .collection(COLLECTIONS.BOARD_LATEST)
        .doc(boardLatest.boardKey)
        .set(boardLatest);
    },

    async saveSnapshot(snapshot: Snapshot): Promise<void> {
      const docId = snapshot.isDailyArchive
        ? snapshotDailyArchiveDocId(snapshot.boardKey, snapshot.dateKey)
        : snapshotFineDocId(snapshot.boardKey, snapshot.capturedAt);
      await db.collection(COLLECTIONS.SNAPSHOTS).doc(docId).set(snapshot);
    },

    async getLatestDailyArchiveInRange(
      boardKey: BoardKey,
      range: DateKeyRange,
    ): Promise<Snapshot | null> {
      const result = await db
        .collection(COLLECTIONS.SNAPSHOTS)
        .where({
          boardKey,
          isDailyArchive: true,
          dateKey: _.gte(range.startDateKey).and(_.lte(range.endDateKey)),
        })
        .orderBy("dateKey", "desc")
        .limit(1)
        .get();
      const doc = result.data[0] as
        | (Snapshot & { _id?: unknown })
        | undefined;
      return doc ? stripDocId(doc) : null;
    },

    async deleteFineSnapshotsBefore(
      boardKey: BoardKey,
      cutoffDateKey: DateKey,
    ): Promise<void> {
      await db
        .collection(COLLECTIONS.SNAPSHOTS)
        .where({
          boardKey,
          isDailyArchive: false,
          dateKey: _.lt(cutoffDateKey),
        })
        .remove();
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
