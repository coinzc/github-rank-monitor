import {
  COLLECTIONS,
  DAILY_ALL_BOARD,
  isValidDateKey,
  makeBoardKey,
  snapshotDailyArchiveDocId,
  type Board,
  type BoardLatest,
  type DateKey,
  type Snapshot,
} from "@github-rank-monitor/shared";
import { CLOUDBASE_CLIENT_PAGE_LIMIT } from "../config";

const DEFAULT_ARCHIVE_DATES_LIMIT = 60;

interface ArchiveDateProjectionDoc {
  readonly dateKey?: string;
}

export async function fetchBoardLatest(
  board: Board = DAILY_ALL_BOARD,
): Promise<BoardLatest | null> {
  const db = wx.cloud.database();
  const boardKey = makeBoardKey(board);
  const result = await db
    .collection(COLLECTIONS.BOARD_LATEST)
    .where({ _id: boardKey })
    .limit(1)
    .get();

  const docs = result.data as unknown as BoardLatest[];
  return docs[0] ?? null;
}

export async function fetchArchivedSnapshot(
  board: Board,
  dateKey: DateKey,
): Promise<Snapshot | null> {
  const db = wx.cloud.database();
  const docId = snapshotDailyArchiveDocId(makeBoardKey(board), dateKey);
  const result = await db
    .collection(COLLECTIONS.SNAPSHOTS)
    .where({ _id: docId })
    .limit(1)
    .get();

  const docs = result.data as unknown as Snapshot[];
  return docs[0] ?? null;
}

export async function fetchAvailableArchiveDates(
  board: Board,
  todayDateKey: DateKey,
  limit = DEFAULT_ARCHIVE_DATES_LIMIT,
): Promise<DateKey[]> {
  if (!Number.isFinite(limit) || limit <= 0) {
    return [];
  }

  const maxResults = Math.floor(limit);
  const db = wx.cloud.database();
  const _ = db.command;
  const boardKey = makeBoardKey(board);
  const seen = new Set<DateKey>();
  const dates: DateKey[] = [];
  let offset = 0;

  while (dates.length < maxResults) {
    const pageSize = Math.min(
      CLOUDBASE_CLIENT_PAGE_LIMIT,
      maxResults - dates.length,
    );
    const result = await db
      .collection(COLLECTIONS.SNAPSHOTS)
      .where({
        boardKey,
        isDailyArchive: true,
        dateKey: _.lt(todayDateKey),
      })
      .field({ dateKey: true })
      .orderBy("dateKey", "desc")
      .skip(offset)
      .limit(pageSize)
      .get();

    const batch = result.data as unknown as ArchiveDateProjectionDoc[];
    for (const doc of batch) {
      if (
        typeof doc?.dateKey === "string" &&
        isValidDateKey(doc.dateKey) &&
        doc.dateKey < todayDateKey &&
        !seen.has(doc.dateKey)
      ) {
        seen.add(doc.dateKey);
        dates.push(doc.dateKey);
      }
    }

    if (batch.length < pageSize) {
      break;
    }
    offset += batch.length;
  }

  return dates;
}
