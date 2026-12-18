import {
  DAILY_ALL_BOARD,
  makeBoardKey,
  type Board,
  type BoardLatest,
} from "@github-rank-monitor/shared";
import { COLLECTIONS } from "../config";

export async function fetchBoardLatest(
  board: Board = DAILY_ALL_BOARD,
): Promise<BoardLatest | null> {
  const db = wx.cloud.database();
  const boardKey = makeBoardKey(board.period, board.languageScope);
  const result = await db
    .collection(COLLECTIONS.BOARD_LATEST)
    .where({ _id: boardKey })
    .limit(1)
    .get();

  const docs = result.data as unknown as BoardLatest[];
  return docs[0] ?? null;
}
