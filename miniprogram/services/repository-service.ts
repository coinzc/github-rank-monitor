import {
  COLLECTIONS,
  repositoryDocId,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";

export async function fetchRepositoryBySlug(
  slug: RepositorySlug,
): Promise<Repository | null> {
  const db = wx.cloud.database();
  const docId = repositoryDocId(slug);
  const result = await db
    .collection(COLLECTIONS.REPOSITORIES)
    .where({ _id: docId })
    .limit(1)
    .get();

  const docs = result.data as unknown as Repository[];
  return docs[0] ?? null;
}

export async function fetchRepositoriesBySlugs(
  slugs: readonly RepositorySlug[],
): Promise<Map<string, Repository>> {
  const uniqueDocIds = Array.from(new Set(slugs.map(repositoryDocId)));
  const byDocId = new Map<string, Repository>();

  if (uniqueDocIds.length === 0) {
    return byDocId;
  }

  const db = wx.cloud.database();
  const _ = db.command;

  for (
    let offset = 0;
    offset < uniqueDocIds.length;
    offset += CLOUDBASE_CLIENT_PAGE_LIMIT
  ) {
    const batch = uniqueDocIds.slice(
      offset,
      offset + CLOUDBASE_CLIENT_PAGE_LIMIT,
    );
    const result = await db
      .collection(COLLECTIONS.REPOSITORIES)
      .where({ _id: _.in(batch) })
      .limit(CLOUDBASE_CLIENT_PAGE_LIMIT)
      .get();

    const docs = result.data as unknown as Repository[];
    for (const repository of docs) {
      if (repository?.slug) {
        byDocId.set(repositoryDocId(repository.slug), repository);
      }
    }
  }

  return byDocId;
}
