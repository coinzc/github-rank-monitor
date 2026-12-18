import {
  DAILY_ALL_BOARD,
  LANGUAGE_SCOPE_DEFINITIONS,
  PERIOD_DEFINITIONS,
  filterRankEntries,
  getPeriodDefinition,
  toUtc8DateKey,
  type BoardCapture,
  type DateKey,
  type LanguageScope,
  type LanguageScopeDefinition,
  type Period,
  type PeriodDefinition,
  type RankEntry,
} from "@github-rank-monitor/shared";
import {
  fetchArchivedSnapshot,
  fetchBoardLatest,
} from "../../services/board-service";

type PageStatus = "loading" | "ready" | "empty" | "error";
type MovementTone = "new" | "up" | "down" | "flat" | "";

interface DisplayRankEntry extends RankEntry {
  readonly totalStarsLabel: string;
  readonly starsGainedLabel: string;
  readonly briefOneLineText: string;
  readonly movementTone: MovementTone;
  readonly movementLabel: string;
  readonly streakLabel: string;
}

interface BoardPageData {
  status: PageStatus;
  activePeriod: Period;
  activeLanguageScope: LanguageScope;
  gainUnitLabel: string;
  periodOptions: readonly PeriodDefinition[];
  languageOptions: readonly LanguageScopeDefinition[];
  newOnly: boolean;
  todayDateKey: DateKey;
  selectedDate: DateKey | "";
  pickerDateValue: DateKey;
  isColdStart: boolean;
  entries: DisplayRankEntry[];
  updatedLabel: string;
  emptyMessage: string;
  errorMessage: string;
}

interface BoardPageCustom {
  requestSequence: number;
  allEntries: RankEntry[];
  loadBoard(isRefresh?: boolean): Promise<void>;
  applyDateSelection(selectedDate: DateKey | ""): void;
  applyFilter(): void;
  onSelectPeriod(
    event: WechatMiniprogram.TouchEvent<{ period?: Period }>,
  ): void;
  onSelectLanguageScope(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onSelectNewOnly(
    event: WechatMiniprogram.TouchEvent<{ newOnly?: string }>,
  ): void;
  onSelectDate(event: WechatMiniprogram.CustomEvent<{ value: string }>): void;
  onReturnToToday(): void;
  onRetry(): void;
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

function describeMovement(
  entry: RankEntry,
  isColdStart: boolean,
): { movementTone: MovementTone; movementLabel: string } {
  if (isColdStart) {
    return { movementTone: "", movementLabel: "" };
  }
  if (entry.isNewEntry === true) {
    return { movementTone: "new", movementLabel: "NEW" };
  }
  if (typeof entry.rankDelta !== "number") {
    return { movementTone: "", movementLabel: "" };
  }
  if (entry.rankDelta > 0) {
    return { movementTone: "up", movementLabel: `↑${entry.rankDelta}` };
  }
  if (entry.rankDelta < 0) {
    return {
      movementTone: "down",
      movementLabel: `↓${Math.abs(entry.rankDelta)}`,
    };
  }
  return { movementTone: "flat", movementLabel: "—" };
}

function describeStreak(entry: RankEntry): string {
  if (typeof entry.consecutiveDays === "number") {
    return `连榜 ${entry.consecutiveDays} 天`;
  }
  if (typeof entry.cumulativeAppearances === "number") {
    return `累计上榜 ${entry.cumulativeAppearances} 次`;
  }
  return "";
}

function toDisplayEntries(
  entries: readonly RankEntry[],
  isColdStart: boolean,
): DisplayRankEntry[] {
  return entries.map((entry) => {
    const { movementTone, movementLabel } = describeMovement(
      entry,
      isColdStart,
    );
    const briefOneLineText =
      typeof entry.briefOneLine === "string" ? entry.briefOneLine.trim() : "";
    return {
      ...entry,
      totalStarsLabel: formatStarCount(entry.totalStars),
      starsGainedLabel: formatGainCount(entry.starsGained),
      briefOneLineText,
      movementTone,
      movementLabel,
      streakLabel: describeStreak(entry),
    };
  });
}

const initialToday = toUtc8DateKey(new Date());

Page<BoardPageData, BoardPageCustom>({
  requestSequence: 0,
  allEntries: [],

  data: {
    status: "loading",
    activePeriod: DAILY_ALL_BOARD.period,
    activeLanguageScope: DAILY_ALL_BOARD.languageScope,
    gainUnitLabel: getPeriodDefinition(DAILY_ALL_BOARD.period).gainUnitLabel,
    periodOptions: PERIOD_DEFINITIONS,
    languageOptions: LANGUAGE_SCOPE_DEFINITIONS,
    newOnly: false,
    todayDateKey: initialToday,
    selectedDate: "",
    pickerDateValue: initialToday,
    isColdStart: false,
    entries: [],
    updatedLabel: "",
    emptyMessage: "该榜单暂无数据，等待同步",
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
      gainUnitLabel: getPeriodDefinition(period).gainUnitLabel,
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

  onSelectNewOnly(event) {
    const raw = event.currentTarget.dataset.newOnly;
    const nextNewOnly = raw === "true";
    if (nextNewOnly === this.data.newOnly) {
      return;
    }
    this.setData({ newOnly: nextNewOnly });
    this.applyFilter();
  },

  applyDateSelection(nextSelectedDate) {
    const today = toUtc8DateKey(new Date());
    const normalized: DateKey | "" =
      nextSelectedDate && nextSelectedDate < today ? nextSelectedDate : "";
    this.setData({
      todayDateKey: today,
      selectedDate: normalized,
      pickerDateValue: normalized || today,
    });
    void this.loadBoard(false);
  },

  onSelectDate(event) {
    const picked = event.detail.value as DateKey;
    if (!picked) {
      return;
    }
    this.applyDateSelection(picked);
  },

  onReturnToToday() {
    if (!this.data.selectedDate) {
      return;
    }
    this.applyDateSelection("");
  },

  onRetry() {
    void this.loadBoard(false);
  },

  applyFilter() {
    const filtered = filterRankEntries(this.allEntries, {
      newOnly: this.data.newOnly,
    });
    this.setData({
      entries: toDisplayEntries(filtered, this.data.isColdStart),
    });
  },

  async loadBoard(isRefresh = false) {
    const requestId = ++this.requestSequence;
    const today = toUtc8DateKey(new Date());
    const board = {
      period: this.data.activePeriod,
      languageScope: this.data.activeLanguageScope,
    };
    const historicalDate = this.data.selectedDate;
    const pickerDateValue = historicalDate || today;

    if (!isRefresh) {
      this.allEntries = [];
      this.setData({
        status: "loading",
        todayDateKey: today,
        pickerDateValue,
        entries: [],
        updatedLabel: "",
        errorMessage: "",
      });
    }

    try {
      const boardCapture: BoardCapture | null = historicalDate
        ? await fetchArchivedSnapshot(board, historicalDate)
        : await fetchBoardLatest(board);

      if (requestId !== this.requestSequence) {
        return;
      }

      if (!boardCapture || boardCapture.entries.length === 0) {
        this.allEntries = [];
        this.setData({
          status: "empty",
          todayDateKey: today,
          pickerDateValue,
          isColdStart: false,
          entries: [],
          updatedLabel: boardCapture
            ? formatCapturedAtUtc8(boardCapture.capturedAt)
            : "",
          emptyMessage: historicalDate
            ? `${historicalDate} 暂无该榜单的历史归档`
            : "该榜单暂无数据，等待同步",
        });
        return;
      }

      const isColdStart = Boolean(boardCapture.isColdStart);
      this.allEntries = [...boardCapture.entries];
      const filtered = filterRankEntries(this.allEntries, {
        newOnly: this.data.newOnly,
      });
      this.setData({
        status: "ready",
        todayDateKey: today,
        pickerDateValue,
        isColdStart,
        entries: toDisplayEntries(filtered, isColdStart),
        updatedLabel: formatCapturedAtUtc8(boardCapture.capturedAt),
      });
    } catch (error) {
      if (requestId !== this.requestSequence) {
        return;
      }

      console.error("Failed to load board:", board, historicalDate, error);
      if (isRefresh && this.allEntries.length > 0) {
        wx.showToast({
          title: "刷新失败，请稍后重试",
          icon: "none",
        });
        return;
      }

      this.allEntries = [];
      this.setData({
        status: "error",
        todayDateKey: today,
        pickerDateValue,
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
