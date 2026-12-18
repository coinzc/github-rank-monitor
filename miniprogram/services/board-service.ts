import {
  COLLECTIONS,
  DAILY_ALL_BOARD,
  makeBoardKey,
  snapshotDailyArchiveDocId,
  type Board,
  type BoardLatest,
  type DateKey,
  type Snapshot,
} from "@github-rank-monitor/shared";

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
