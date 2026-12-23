import cloudbase from "@cloudbase/node-sdk";
import {
  COLLECTIONS,
  normalizeRepositorySlug,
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

const CLOUDBASE_ADMIN_BATCH_LIMIT = 100;

function parseCanonicalSlug(value: unknown): RepositorySlug | null {
  if (typeof value !== "string") {
    return null;
  }
  const parts = value.trim().split("/");
  if (parts.length !== 2) {
    return null;
  }
  const owner = parts[0]?.trim() ?? "";
  const name = parts[1]?.trim() ?? "";
  if (owner.length === 0 || name.length === 0) {
    return null;
  }
  return normalizeRepositorySlug(owner, name);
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

    async getRepositories(
      slugs: readonly RepositorySlug[],
    ): Promise<Repository[]> {
      const uniqueDocIds = Array.from(
        new Set(slugs.map((slug) => repositoryDocId(slug))),
      );
      if (uniqueDocIds.length === 0) {
        return [];
      }

      const repositories: Repository[] = [];
      for (
        let offset = 0;
        offset < uniqueDocIds.length;
        offset += CLOUDBASE_ADMIN_BATCH_LIMIT
      ) {
        const chunk = uniqueDocIds.slice(
          offset,
          offset + CLOUDBASE_ADMIN_BATCH_LIMIT,
        );
        const result = await db
          .collection(COLLECTIONS.REPOSITORIES)
          .where({ _id: _.in(chunk) })
          .limit(chunk.length)
          .get();
        const docs = result.data as Array<Repository & { _id?: unknown }>;
        for (const doc of docs) {
          if (doc) {
            repositories.push(stripDocId(doc));
          }
        }
      }

      return repositories;
    },

    async listDistinctBookmarkedSlugs(): Promise<RepositorySlug[]> {
      const uniqueSlugsByDocId = new Map<string, RepositorySlug>();
      let lastId: string | null = null;

      while (true) {
        const baseQuery = db.collection(COLLECTIONS.READER_BOOKMARKS);
        const scopedQuery = lastId
          ? baseQuery.where({ _id: _.gt(lastId) })
          : baseQuery;
        const result = await scopedQuery
          .orderBy("_id", "asc")
          .field({ _id: true, slug: true })
          .limit(CLOUDBASE_ADMIN_BATCH_LIMIT)
          .get();

        const docs = result.data as Array<{ _id?: unknown; slug?: unknown }>;
        if (docs.length === 0) {
          break;
        }

        for (const doc of docs) {
          const canonicalSlug = parseCanonicalSlug(doc.slug);
          if (!canonicalSlug) {
            continue;
          }
          const docId = repositoryDocId(canonicalSlug);
          if (!uniqueSlugsByDocId.has(docId)) {
            uniqueSlugsByDocId.set(docId, canonicalSlug);
          }
        }

        if (docs.length < CLOUDBASE_ADMIN_BATCH_LIMIT) {
          break;
        }

        const tailId = docs[docs.length - 1]?._id;
        if (typeof tailId !== "string" || tailId === lastId) {
          break;
        }
        lastId = tailId;
      }

      return Array.from(uniqueSlugsByDocId.values());
    },
  };
}
