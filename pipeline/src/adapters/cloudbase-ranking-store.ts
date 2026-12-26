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
const CLOUDBASE_REQUEST_TIMEOUT_MS = 30_000;
const CLOUDBASE_MAX_ATTEMPTS = 3;
const CLOUDBASE_RETRY_BASE_DELAY_MS = 500;

const TRANSIENT_ERROR_CODES = new Set([
  "ESOCKETTIMEDOUT",
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "EAI_AGAIN",
]);

const TRANSIENT_ERROR_PATTERNS = [
  /request timeout/i,
  /connect timeout/i,
  /socket hang up/i,
  /network error/i,
  /exceeded time limit/i,
  /INTERNAL_ERROR/i,
];

export function isTransientCloudBaseError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && TRANSIENT_ERROR_CODES.has(code)) {
    return true;
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message
        : "";
  return TRANSIENT_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withCloudBaseRetry<T>(
  operationName: string,
  operation: () => Promise<T>,
  options: {
    readonly maxAttempts?: number;
    readonly baseDelayMs?: number;
    readonly sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? CLOUDBASE_MAX_ATTEMPTS);
  const baseDelayMs = options.baseDelayMs ?? CLOUDBASE_RETRY_BASE_DELAY_MS;
  const sleep = options.sleep ?? defaultSleep;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isTransientCloudBaseError(error)) {
        throw error;
      }
      const delayMs = baseDelayMs * 3 ** (attempt - 1);
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(
        `[CloudBase] Transient error in ${operationName} (attempt ${attempt}/${maxAttempts}): ${reason}; retrying in ${delayMs}ms`,
      );
      await sleep(delayMs);
    }
  }
  throw lastError;
}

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
    timeout: CLOUDBASE_REQUEST_TIMEOUT_MS,
  });
  const db = app.database();
  const _ = db.command;

  return {
    async saveBoardLatest(boardLatest: BoardLatest): Promise<void> {
      await withCloudBaseRetry(`saveBoardLatest(${boardLatest.boardKey})`, () =>
        db
          .collection(COLLECTIONS.BOARD_LATEST)
          .doc(boardLatest.boardKey)
          .set(boardLatest),
      );
    },

    async saveSnapshot(snapshot: Snapshot): Promise<void> {
      const docId = snapshot.isDailyArchive
        ? snapshotDailyArchiveDocId(snapshot.boardKey, snapshot.dateKey)
        : snapshotFineDocId(snapshot.boardKey, snapshot.capturedAt);
      await withCloudBaseRetry(`saveSnapshot(${docId})`, () =>
        db.collection(COLLECTIONS.SNAPSHOTS).doc(docId).set(snapshot),
      );
    },

    async getLatestDailyArchiveInRange(
      boardKey: BoardKey,
      range: DateKeyRange,
    ): Promise<Snapshot | null> {
      const result = await withCloudBaseRetry(
        `getLatestDailyArchiveInRange(${boardKey})`,
        () =>
          db
            .collection(COLLECTIONS.SNAPSHOTS)
            .where({
              boardKey,
              isDailyArchive: true,
              dateKey: _.gte(range.startDateKey).and(_.lte(range.endDateKey)),
            })
            .orderBy("dateKey", "desc")
            .limit(1)
            .get(),
      );
      const doc = result.data[0] as
        | (Snapshot & { _id?: unknown })
        | undefined;
      return doc ? stripDocId(doc) : null;
    },

    async deleteFineSnapshotsBefore(
      boardKey: BoardKey,
      cutoffDateKey: DateKey,
    ): Promise<void> {
      await withCloudBaseRetry(`deleteFineSnapshotsBefore(${boardKey})`, () =>
        db
          .collection(COLLECTIONS.SNAPSHOTS)
          .where({
            boardKey,
            isDailyArchive: false,
            dateKey: _.lt(cutoffDateKey),
          })
          .remove(),
      );
    },

    async upsertRepository(repository: Repository): Promise<void> {
      const docId = repositoryDocId(repository.slug);
      await withCloudBaseRetry(`upsertRepository(${docId})`, () =>
        db.collection(COLLECTIONS.REPOSITORIES).doc(docId).set(repository),
      );
    },

    async getRepository(slug: RepositorySlug): Promise<Repository | null> {
      const docId = repositoryDocId(slug);
      const result = await withCloudBaseRetry(`getRepository(${docId})`, () =>
        db
          .collection(COLLECTIONS.REPOSITORIES)
          .where({ _id: docId })
          .limit(1)
          .get(),
      );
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
        const result = await withCloudBaseRetry(
          `getRepositories(offset=${offset}, size=${chunk.length})`,
          () =>
            db
              .collection(COLLECTIONS.REPOSITORIES)
              .where({ _id: _.in(chunk) })
              .limit(chunk.length)
              .get(),
        );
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
        const cursor = lastId;
        const result = await withCloudBaseRetry(
          `listDistinctBookmarkedSlugs(after=${cursor ?? "start"})`,
          () => {
            const baseQuery = db.collection(COLLECTIONS.READER_BOOKMARKS);
            const scopedQuery = cursor
              ? baseQuery.where({ _id: _.gt(cursor) })
              : baseQuery;
            return scopedQuery
              .orderBy("_id", "asc")
              .field({ _id: true, slug: true })
              .limit(CLOUDBASE_ADMIN_BATCH_LIMIT)
              .get();
          },
        );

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
