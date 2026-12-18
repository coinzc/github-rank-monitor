import {
  COLLECTIONS,
  repositoryDocId,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";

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
