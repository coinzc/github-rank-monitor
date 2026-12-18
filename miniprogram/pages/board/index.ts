import {
  DAILY_ALL_BOARD,
  type BoardLatest,
  type RankEntry,
} from "@github-rank-monitor/shared";
import { fetchBoardLatest } from "../../services/board-service";

type PageStatus = "loading" | "ready" | "empty" | "error";

interface DisplayRankEntry extends RankEntry {
  readonly totalStarsLabel: string;
  readonly starsGainedLabel: string;
}

interface BoardPageData {
  status: PageStatus;
  entries: DisplayRankEntry[];
  updatedLabel: string;
  errorMessage: string;
}

function formatStarCount(count: number): string {
  if (count >= 1000) {
    return `${(count / 1000).toFixed(1)}k`;
  }
  return String(count);
}

function formatGainCount(count: number): string {
  return count.toLocaleString("en-US");
}

function formatCapturedAtUtc8(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const utc8 = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(utc8.getUTCMonth() + 1)}-${pad(utc8.getUTCDate())} ${pad(utc8.getUTCHours())}:${pad(utc8.getUTCMinutes())}`;
}

function toDisplayEntries(boardLatest: BoardLatest): DisplayRankEntry[] {
  return boardLatest.entries.map((entry) => ({
    ...entry,
    totalStarsLabel: formatStarCount(entry.totalStars),
    starsGainedLabel: formatGainCount(entry.starsGained),
  }));
}

Page<BoardPageData, { loadBoard(isRefresh?: boolean): Promise<void>; onRetry(): void }>({
  data: {
    status: "loading",
    entries: [],
    updatedLabel: "",
    errorMessage: "",
  },

  onLoad() {
    void this.loadBoard(false);
  },

  onPullDownRefresh() {
    void this.loadBoard(true);
  },

  onRetry() {
    void this.loadBoard(false);
  },

  async loadBoard(isRefresh = false) {
    if (!isRefresh) {
      this.setData({ status: "loading", errorMessage: "" });
    }

    try {
      const boardLatest = await fetchBoardLatest(DAILY_ALL_BOARD);
      if (!boardLatest || boardLatest.entries.length === 0) {
        this.setData({
          status: "empty",
          entries: [],
          updatedLabel: boardLatest ? formatCapturedAtUtc8(boardLatest.capturedAt) : "",
        });
        return;
      }

      this.setData({
        status: "ready",
        entries: toDisplayEntries(boardLatest),
        updatedLabel: formatCapturedAtUtc8(boardLatest.capturedAt),
      });
    } catch (error) {
      console.error("Failed to load daily all-languages board:", error);
      this.setData({
        status: "error",
        errorMessage: "榜单加载失败，请下拉或点击重试",
      });
    } finally {
      if (isRefresh) {
        wx.stopPullDownRefresh();
      }
    }
  },
});
