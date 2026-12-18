import {
  DAILY_ALL_BOARD,
  LANGUAGE_SCOPE_DEFINITIONS,
  PERIOD_DEFINITIONS,
  type BoardLatest,
  type LanguageScope,
  type LanguageScopeDefinition,
  type Period,
  type PeriodDefinition,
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
  activePeriod: Period;
  activeLanguageScope: LanguageScope;
  gainUnitLabel: string;
  periodOptions: readonly PeriodDefinition[];
  languageOptions: readonly LanguageScopeDefinition[];
  entries: DisplayRankEntry[];
  updatedLabel: string;
  errorMessage: string;
}

interface BoardPageCustom {
  requestSequence: number;
  loadBoard(isRefresh?: boolean): Promise<void>;
  onSelectPeriod(
    event: WechatMiniprogram.TouchEvent<{ period?: Period }>,
  ): void;
  onSelectLanguageScope(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onRetry(): void;
}

function getGainUnitLabel(period: Period): string {
  const matched = PERIOD_DEFINITIONS.find((item) => item.period === period);
  return matched ? matched.gainUnitLabel : "今日";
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

Page<BoardPageData, BoardPageCustom>({
  requestSequence: 0,

  data: {
    status: "loading",
    activePeriod: DAILY_ALL_BOARD.period,
    activeLanguageScope: DAILY_ALL_BOARD.languageScope,
    gainUnitLabel: getGainUnitLabel(DAILY_ALL_BOARD.period),
    periodOptions: PERIOD_DEFINITIONS,
    languageOptions: LANGUAGE_SCOPE_DEFINITIONS,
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

  onSelectPeriod(event) {
    const period = event.currentTarget.dataset.period;
    if (!period || period === this.data.activePeriod) {
      return;
    }

    this.setData({
      activePeriod: period,
      gainUnitLabel: getGainUnitLabel(period),
    });
    void this.loadBoard(false);
  },

  onSelectLanguageScope(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!scope || scope === this.data.activeLanguageScope) {
      return;
    }

    this.setData({
      activeLanguageScope: scope,
    });
    void this.loadBoard(false);
  },

  onRetry() {
    void this.loadBoard(false);
  },

  async loadBoard(isRefresh = false) {
    const requestId = ++this.requestSequence;
    const board = {
      period: this.data.activePeriod,
      languageScope: this.data.activeLanguageScope,
    };

    if (!isRefresh) {
      this.setData({
        status: "loading",
        entries: [],
        updatedLabel: "",
        errorMessage: "",
      });
    }

    try {
      const boardLatest = await fetchBoardLatest(board);
      if (requestId !== this.requestSequence) {
        return;
      }

      if (!boardLatest || boardLatest.entries.length === 0) {
        this.setData({
          status: "empty",
          entries: [],
          updatedLabel: boardLatest
            ? formatCapturedAtUtc8(boardLatest.capturedAt)
            : "",
        });
        return;
      }

      this.setData({
        status: "ready",
        entries: toDisplayEntries(boardLatest),
        updatedLabel: formatCapturedAtUtc8(boardLatest.capturedAt),
      });
    } catch (error) {
      if (requestId !== this.requestSequence) {
        return;
      }

      console.error("Failed to load board:", board, error);
      if (isRefresh && this.data.entries.length > 0) {
        wx.showToast({
          title: "刷新失败，请稍后重试",
          icon: "none",
        });
        return;
      }

      this.setData({
        status: "error",
        updatedLabel: "",
        errorMessage: "榜单加载失败，请下拉或点击重试",
      });
    } finally {
      if (isRefresh) {
        wx.stopPullDownRefresh();
      }
    }
  },
});
