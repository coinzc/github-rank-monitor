import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";

export interface StoredSlugDoc {
  readonly _id?: string;
  readonly slugKey?: string;
}

export async function fetchOrderedReaderDocs<T>(
  collectionName: string,
  orderField: string,
  maxDocs?: number,
): Promise<T[]> {
  const db = wx.cloud.database();
  const docs: T[] = [];
  let offset = 0;

  while (true) {
    const remaining =
      maxDocs !== undefined ? maxDocs - docs.length : CLOUDBASE_CLIENT_PAGE_LIMIT;
    if (remaining <= 0) {
      break;
    }

    const pageSize = Math.min(CLOUDBASE_CLIENT_PAGE_LIMIT, remaining);
    const response = await db
      .collection(collectionName)
      .orderBy(orderField, "desc")
      .skip(offset)
      .limit(pageSize)
      .get();

    const batch = response.data as unknown as T[];
    docs.push(...batch);

    if (batch.length < pageSize) {
      break;
    }
    offset += batch.length;
  }

  return docs;
}

export async function upsertReaderDocBySlugKey(
  collectionName: string,
  slugKey: string,
  record: Record<string, unknown>,
): Promise<void> {
  const db = wx.cloud.database();
  const existing = await db
    .collection(collectionName)
    .where({ slugKey })
    .limit(1)
    .get();
  const existingDoc = (existing.data as unknown as StoredSlugDoc[])[0];

  if (existingDoc?._id) {
    await db
      .collection(collectionName)
      .doc(existingDoc._id)
      .update({ data: record });
  } else {
    await db.collection(collectionName).add({ data: record });
  }
}

export async function removeReaderDocsBySlugKey(
  collectionName: string,
  slugKey: string,
): Promise<void> {
  const db = wx.cloud.database();
  const existing = await db
    .collection(collectionName)
    .where({ slugKey })
    .limit(CLOUDBASE_CLIENT_PAGE_LIMIT)
    .get();
  const docs = existing.data as unknown as StoredSlugDoc[];

  for (const doc of docs) {
    if (doc._id) {
      await db.collection(collectionName).doc(doc._id).remove();
    }
  }
}
