import {
  BOARD_SORT_MODE_DEFINITIONS,
  DAILY_ALL_BOARD,
  PERIOD_DEFINITIONS,
  computeObservatoryPulse,
  computeSurgeRatio,
  getBoardSortModeDefinition,
  getLanguageScopeDefinition,
  getPeriodDefinition,
  isBoardSortMode,
  isLanguageScope,
  makeBoardKey,
  orderLanguageScopes,
  parseBoardRouteParams,
  projectBoardRankEntries,
  resolveAdjacentArchiveDates,
  serializeBoardShareQuery,
  toUtc8DateKey,
  type BoardCapture,
  type BoardSortMode,
  type BoardSortModeDefinition,
  type DateKey,
  type LanguageScope,
  type LanguageScopeDefinition,
  type ObservatoryLanguageShare,
  type Period,
  type PeriodDefinition,
  type ProjectedRankEntry,
  type RankEntry,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import {
  fetchArchivedSnapshot,
  fetchAvailableArchiveDates,
  fetchBoardLatest,
} from "../../services/board-service";
import {
  addBookmarkFromRankEntry,
  ensureBookmarksHydrated,
  isBookmarksHydrated,
  isSlugBookmarkedInCache,
  removeBookmark,
} from "../../services/bookmark-service";
import {
  ensurePreferencesHydrated,
  getCachedPinnedLanguageScopes,
  isPreferencesHydrated,
} from "../../services/preferences-service";
import {
  ensureReadMarkersHydrated,
  getCachedReadMarkers,
  isReadMarkersHydrated,
  markRepositoryAsRead,
  unmarkRepositoryAsRead,
} from "../../services/read-marker-service";
import {
  formatCompactNumber,
  formatGainCount,
  formatNewbornBadge,
  formatSurgeRatio,
  formatUtc8DateTime,
} from "../../utils/format";
import {
  OTHER_LANGUAGE_COLOR,
  getLanguageColor,
} from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS_DATA,
  getNavMetricsData,
  syncPageNavMetrics,
} from "../../utils/nav-metrics";
import {
  clearMePinnedLanguageScopesFocus,
  consumeBoardTabTarget,
  requestMePinnedLanguageScopesFocus,
} from "../../utils/tab-focus";

type PageStatus = "loading" | "ready" | "empty" | "error";
type ArchiveDatesStatus = "idle" | "loading" | "ready" | "error";
type MovementTone = "new" | "up" | "down" | "flat" | "";
type PodiumTier = "gold" | "silver" | "bronze" | "";

const RADAR_SWEEP_RESET_MS = 1350;
const READ_HIDE_UNDO_MS = 5000;
const ARCHIVE_DATES_LIMIT = 60;
const ARCHIVE_ROW_HEIGHT_RPX = 84;
const ARCHIVE_SCROLL_MAX_HEIGHT_RPX = 480;

type DisplayLanguageOption = LanguageScopeDefinition & {
  readonly dotColor: string;
};

type ObservatoryBeaconKind = "gain" | "climber" | "supernova";
type ObservatoryBeaconIconName = "bolt" | "rocket" | "spark";

interface DisplayObservatoryLanguageShare extends ObservatoryLanguageShare {
  readonly color: string;
  readonly tappable: boolean;
}

interface DisplayObservatoryBeacon {
  readonly kind: ObservatoryBeaconKind;
  readonly iconName: ObservatoryBeaconIconName;
  readonly badge: string;
  readonly slug: RepositorySlug;
  readonly name: string;
  readonly metricLabel: string;
}

interface DisplayObservatoryPulse {
  readonly totalStarsGainedLabel: string;
  readonly isStarsWeighted: boolean;
  readonly topGainSlug: RepositorySlug | "";
  readonly hasExpandableDetails: boolean;
  readonly languageShares: readonly DisplayObservatoryLanguageShare[];
  readonly beacons: readonly DisplayObservatoryBeacon[];
}

interface DisplayRankEntry extends RankEntry {
  readonly isRead: boolean;
  readonly isBookmarked: boolean;
  readonly rankLabel: string;
  readonly officialRankLabel: string;
  readonly surgeRatioLabel: string;
  readonly totalStarsLabel: string;
  readonly starsGainedLabel: string;
  readonly briefOneLineText: string;
  readonly displaySummary: string;
  readonly hasBrief: boolean;
  readonly languageColor: string;
  readonly movementTone: MovementTone;
  readonly movementLabel: string;
  readonly streakLabel: string;
  readonly newbornLabel: string;
  readonly podiumTier: PodiumTier;
}

interface DisplayEntriesContext {
  readonly sortMode: BoardSortMode;
  readonly isColdStart: boolean;
  readonly snapshotReferenceTime: Date;
}

interface BoardPageData {
  navTopPx: number;
  navHeightPx: number;
  capsuleRightPx: number;
  navBarBottomPx: number;
  status: PageStatus;
  activePeriod: Period;
  activeLanguageScope: LanguageScope;
  activeSortMode: BoardSortMode;
  activeSortLabel: string;
  activePeriodLabel: string;
  activeLanguageLabel: string;
  gainUnitLabel: string;
  periodOptions: readonly PeriodDefinition[];
  languageOptions: readonly DisplayLanguageOption[];
  sortOptions: readonly BoardSortModeDefinition[];
  explainerJumpOptions: readonly BoardSortModeDefinition[];
  showSortExplainer: boolean;
  pulseExpanded: boolean;
  languageScrollIntoView: string;
  newOnly: boolean;
  hideRead: boolean;
  todayDateKey: DateKey;
  selectedDate: DateKey | "";
  archiveSheetVisible: boolean;
  archiveDatesStatus: ArchiveDatesStatus;
  availableArchiveDates: readonly DateKey[];
  archiveScrollHeightRpx: number;
  previousArchiveDate: DateKey | "";
  nextArchiveDate: DateKey | "";
  archivePeriodNote: string;
  isColdStart: boolean;
  isSweeping: boolean;
  observatoryPulse: DisplayObservatoryPulse | null;
  totalEntryCount: number;
  newEntryCount: number;
  entries: DisplayRankEntry[];
  undoVisible: boolean;
  undoSlug: RepositorySlug | "";
  undoMessage: string;
  updatedLabel: string;
  emptyMessage: string;
  filteredEmptyMessage: string;
  errorMessage: string;
}

interface BoardPageCustom {
  requestSequence: number;
  archiveDatesRequestSequence: number;
  allEntries: RankEntry[];
  loadedCapturedAt: string;
  hasPlayedInitialSweep: boolean;
  sweepTimer: ReturnType<typeof setTimeout> | null;
  undoTimer: ReturnType<typeof setTimeout> | null;
  archiveDatesCache: Map<string, readonly DateKey[]>;
  inFlightArchiveDatesByKey: Map<string, Promise<readonly DateKey[]>>;
  inFlightBookmarkSlugs: Set<RepositorySlug>;
  readMarkerActionSeqBySlug: Map<RepositorySlug, number>;
  readMarkerActionSequence: number;
  noop(): void;
  clearSweepTimer(): void;
  clearUndoState(): void;
  showReadHideUndo(slug: RepositorySlug): void;
  resolveReadReferenceTime(): Date;
  triggerRadarSweep(): void;
  resetBoardContextForSwitch(patch: Partial<BoardPageData>): void;
  ensureReaderStoresSynced(): void;
  switchLanguageScope(scope: LanguageScope, scrollIntoView: boolean): void;
  loadBoard(isRefresh?: boolean): Promise<void>;
  loadAvailableArchiveDates(forceRefresh?: boolean): Promise<void>;
  syncLanguageOptions(): void;
  ensurePreferencesSynced(): void;
  ensureBookmarksSynced(): void;
  ensureReadMarkersSynced(): void;
  buildFilteredView(options?: {
    readonly isColdStart?: boolean;
    readonly newOnly?: boolean;
    readonly hideRead?: boolean;
  }): {
    totalEntryCount: number;
    newEntryCount: number;
    entries: DisplayRankEntry[];
    filteredEmptyMessage: string;
  };
  buildBoardSharePayload(): { readonly title: string; readonly query: string };
  applyDateSelection(selectedDate: DateKey | ""): void;
  applyFilter(): void;
  onSelectPeriod(
    event: WechatMiniprogram.TouchEvent<{ period?: Period }>,
  ): void;
  onSelectLanguageScope(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onOpenLanguageSettings(): void;
  onTapScanTime(): void;
  onTogglePulseExpanded(): void;
  onTapPulseLanguage(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onSelectSortMode(
    event: WechatMiniprogram.TouchEvent<{ mode?: BoardSortMode }>,
  ): void;
  onToggleSortExplainer(): void;
  onCloseSortExplainer(): void;
  onResetFilters(): void;
  onToggleNewOnly(): void;
  onToggleHideRead(): void;
  onOpenArchiveSheet(): void;
  onCloseArchiveSheet(): void;
  onRetryArchiveDates(): void;
  onPickArchiveDate(
    event: WechatMiniprogram.TouchEvent<{ date?: DateKey }>,
  ): void;
  onStepPreviousArchive(): void;
  onStepNextArchive(): void;
  onReturnToToday(): void;
  onOpenSearch(): void;
  onTapRankEntry(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onToggleBookmark(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onToggleReadMarker(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onUndoHideRead(): Promise<void>;
  onRetry(): void;
}

function toDisplayLanguageOptions(
  ordered: readonly LanguageScopeDefinition[],
): DisplayLanguageOption[] {
  return ordered.map((item) => ({
    ...item,
    dotColor: getLanguageColor(item.scope),
  }));
}

const EXPLAINER_JUMP_SORT_OPTIONS: readonly BoardSortModeDefinition[] =
  BOARD_SORT_MODE_DEFINITIONS.filter((item) => item.mode !== "official");

function formatScopeHeadingLabel(scope: LanguageScope): string {
  if (scope === "all") {
    return "全部语言";
  }
  return getLanguageScopeDefinition(scope)?.label ?? scope;
}

function computeArchiveScrollHeightRpx(dateCount: number): number {
  if (dateCount <= 0) {
    return 0;
  }
  const rows = Math.ceil(dateCount / 2);
  return Math.min(rows * ARCHIVE_ROW_HEIGHT_RPX, ARCHIVE_SCROLL_MAX_HEIGHT_RPX);
}

function describeArchivePeriodNote(period: Period): string {
  if (period === "weekly") {
    return "周榜历史归档为所选日期当日采集的周榜快照";
  }
  if (period === "monthly") {
    return "月榜历史归档为所选日期当日采集的月榜快照";
  }
  return "";
}

function describeMovement(
  entry: RankEntry,
  isColdStart: boolean,
): { movementTone: MovementTone; movementLabel: string } {
  if (isColdStart) {
    return { movementTone: "", movementLabel: "" };
  }
  if (entry.isNewEntry === true) {
    return { movementTone: "new", movementLabel: "新上榜" };
  }
  if (typeof entry.rankDelta !== "number") {
    return { movementTone: "", movementLabel: "" };
  }
  if (entry.rankDelta > 0) {
    return { movementTone: "up", movementLabel: `▲${entry.rankDelta}` };
  }
  if (entry.rankDelta < 0) {
    return {
      movementTone: "down",
      movementLabel: `▼${Math.abs(entry.rankDelta)}`,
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

function resolvePodiumTier(rank: number): PodiumTier {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return "";
}

function describeFilteredEmpty(
  newOnly: boolean,
  hideRead: boolean,
  isColdStart: boolean,
): string {
  if (newOnly && isColdStart) {
    return "首日冷启动暂不展示新上榜标记";
  }
  if (newOnly && hideRead) {
    return "当前榜单暂无未读的新上榜仓库";
  }
  if (hideRead) {
    return "当前榜单的仓库都已阅读";
  }
  return "当前榜单暂无新上榜仓库";
}

function buildDisplayObservatoryPulse(
  entries: readonly RankEntry[],
  languageScope: LanguageScope,
  isColdStart: boolean,
): DisplayObservatoryPulse | null {
  const pulse = computeObservatoryPulse(entries, {
    languageScope,
    isColdStart,
  });
  if (!pulse) {
    return null;
  }

  const languageShares: DisplayObservatoryLanguageShare[] =
    pulse.languageShares.map((share) => ({
      ...share,
      color: share.isOther
        ? OTHER_LANGUAGE_COLOR
        : getLanguageColor(share.languageScope ?? share.label),
      tappable: share.languageScope !== null,
    }));

  const beacons: DisplayObservatoryBeacon[] = [];
  if (pulse.topGain) {
    beacons.push({
      kind: "gain",
      iconName: "bolt",
      badge: "涨星榜首",
      slug: pulse.topGain.slug,
      name: pulse.topGain.name,
      metricLabel: `+${formatGainCount(pulse.topGain.starsGained)}`,
    });
  }
  if (pulse.topClimber) {
    beacons.push({
      kind: "climber",
      iconName: "rocket",
      badge: "跃升最快",
      slug: pulse.topClimber.slug,
      name: pulse.topClimber.name,
      metricLabel: `▲${pulse.topClimber.rankDelta}`,
    });
  }
  if (pulse.topSupernova) {
    beacons.push({
      kind: "supernova",
      iconName: "spark",
      badge: "黑马倍率",
      slug: pulse.topSupernova.slug,
      name: pulse.topSupernova.name,
      metricLabel: formatSurgeRatio(pulse.topSupernova.surgeRatio),
    });
  }

  return {
    totalStarsGainedLabel: formatGainCount(pulse.totalStarsGained),
    isStarsWeighted: pulse.totalStarsGained > 0,
    topGainSlug: pulse.topGain?.slug ?? "",
    hasExpandableDetails: languageShares.length > 0 || beacons.length > 0,
    languageShares,
    beacons,
  };
}

function toDisplayEntries(
  projectedEntries: readonly ProjectedRankEntry[],
  context: DisplayEntriesContext,
): DisplayRankEntry[] {
  const isOfficialOrder = context.sortMode === "official";
  const isSurgeMode = context.sortMode === "surgeRatio";

  return projectedEntries.map(({ entry, isRead }, index) => {
    const { movementTone, movementLabel } = describeMovement(
      entry,
      context.isColdStart,
    );
    const totalStarsLabel = formatCompactNumber(entry.totalStars);
    const streakLabel = describeStreak(entry);
    const newbornLabel = formatNewbornBadge(
      entry.createdAt,
      context.snapshotReferenceTime,
    );
    const briefOneLineText =
      typeof entry.briefOneLine === "string" ? entry.briefOneLine.trim() : "";
    const fallbackDesc =
      typeof entry.description === "string" ? entry.description.trim() : "";

    const displayRank = isOfficialOrder ? entry.rank : index + 1;
    const surgeRatio = isSurgeMode ? computeSurgeRatio(entry) : 0;

    return {
      ...entry,
      isRead,
      isBookmarked: isSlugBookmarkedInCache(entry.slug),
      rankLabel: String(displayRank).padStart(2, "0"),
      officialRankLabel: isOfficialOrder
        ? ""
        : `官方 #${String(entry.rank).padStart(2, "0")}`,
      surgeRatioLabel: isSurgeMode ? formatSurgeRatio(surgeRatio) : "",
      totalStarsLabel,
      starsGainedLabel: formatGainCount(entry.starsGained),
      briefOneLineText,
      displaySummary: briefOneLineText || fallbackDesc,
      hasBrief: Boolean(briefOneLineText),
      languageColor: getLanguageColor(entry.primaryLanguage),
      movementTone,
      movementLabel,
      streakLabel,
      newbornLabel,
      podiumTier: resolvePodiumTier(displayRank),
    };
  });
}

const initialToday = toUtc8DateKey(new Date());
const initialPeriodDef = getPeriodDefinition(DAILY_ALL_BOARD.period);

Page<BoardPageData, BoardPageCustom>({
  requestSequence: 0,
  archiveDatesRequestSequence: 0,
  allEntries: [],
  loadedCapturedAt: "",
  hasPlayedInitialSweep: false,
  sweepTimer: null,
  undoTimer: null,
  archiveDatesCache: new Map(),
  inFlightArchiveDatesByKey: new Map(),
  inFlightBookmarkSlugs: new Set(),
  readMarkerActionSeqBySlug: new Map(),
  readMarkerActionSequence: 0,

  data: {
    ...DEFAULT_NAV_METRICS_DATA,
    status: "loading",
    activePeriod: DAILY_ALL_BOARD.period,
    activeLanguageScope: DAILY_ALL_BOARD.languageScope,
    activeSortMode: "official",
    activeSortLabel: getBoardSortModeDefinition("official").label,
    activePeriodLabel: initialPeriodDef.label,
    activeLanguageLabel: formatScopeHeadingLabel(DAILY_ALL_BOARD.languageScope),
    gainUnitLabel: initialPeriodDef.gainUnitLabel,
    periodOptions: PERIOD_DEFINITIONS,
    languageOptions: toDisplayLanguageOptions(
      orderLanguageScopes(getCachedPinnedLanguageScopes()),
    ),
    sortOptions: BOARD_SORT_MODE_DEFINITIONS,
    explainerJumpOptions: EXPLAINER_JUMP_SORT_OPTIONS,
    showSortExplainer: false,
    pulseExpanded: false,
    languageScrollIntoView: "",
    newOnly: false,
    hideRead: false,
    todayDateKey: initialToday,
    selectedDate: "",
    archiveSheetVisible: false,
    archiveDatesStatus: "idle",
    availableArchiveDates: [],
    archiveScrollHeightRpx: 0,
    previousArchiveDate: "",
    nextArchiveDate: "",
    archivePeriodNote: describeArchivePeriodNote(DAILY_ALL_BOARD.period),
    isColdStart: false,
    isSweeping: false,
    observatoryPulse: null,
    totalEntryCount: 0,
    newEntryCount: 0,
    entries: [],
    undoVisible: false,
    undoSlug: "",
    undoMessage: "",
    updatedLabel: "",
    emptyMessage: "该榜单暂无数据，等待同步",
    filteredEmptyMessage: "",
    errorMessage: "",
  },

  noop() {
    // Blocks touchmove / tap bubbling inside modal bottom sheets.
  },

  onLoad(options?: Record<string, string | undefined>) {
    const today = toUtc8DateKey(new Date());
    const pendingTarget = consumeBoardTabTarget();
    const route = parseBoardRouteParams(options, today);
    const activePeriod = pendingTarget?.period ?? route.period;
    const activeLanguageScope =
      pendingTarget?.languageScope ?? route.languageScope;
    const selectedDate = pendingTarget ? "" : route.selectedDate;
    const periodDef = getPeriodDefinition(activePeriod);
    const navMetrics = getNavMetricsData();

    this.archiveDatesCache = new Map();
    this.inFlightArchiveDatesByKey = new Map();
    this.inFlightBookmarkSlugs = new Set();
    this.readMarkerActionSeqBySlug = new Map();
    this.readMarkerActionSequence = 0;
    this.setData({
      ...navMetrics,
      activePeriod,
      activeLanguageScope,
      activeSortMode: route.sortMode,
      activeSortLabel: getBoardSortModeDefinition(route.sortMode).label,
      activePeriodLabel: periodDef.label,
      activeLanguageLabel: formatScopeHeadingLabel(activeLanguageScope),
      gainUnitLabel: periodDef.gainUnitLabel,
      todayDateKey: today,
      selectedDate,
      archivePeriodNote: describeArchivePeriodNote(activePeriod),
      languageScrollIntoView: pendingTarget
        ? `lang-${activeLanguageScope}`
        : route.hasExplicitScope && activeLanguageScope !== "all"
          ? `lang-${activeLanguageScope}`
          : "",
    });
    this.hasPlayedInitialSweep = false;
    this.sweepTimer = null;
    this.undoTimer = null;
    this.syncLanguageOptions();
    void this.loadBoard(false);
    if (selectedDate) {
      void this.loadAvailableArchiveDates(false);
    }
    this.ensurePreferencesSynced();
    this.ensureBookmarksSynced();
    this.ensureReadMarkersSynced();
  },

  onShow() {
    syncPageNavMetrics(this);
    this.syncLanguageOptions();

    const pendingTarget = consumeBoardTabTarget();
    if (pendingTarget) {
      const scrollIntoView = `lang-${pendingTarget.languageScope}`;
      const needsSwitch =
        pendingTarget.period !== this.data.activePeriod ||
        pendingTarget.languageScope !== this.data.activeLanguageScope ||
        Boolean(this.data.selectedDate) ||
        this.data.status === "error";

      if (needsSwitch) {
        const periodDef = getPeriodDefinition(pendingTarget.period);
        this.resetBoardContextForSwitch({
          activePeriod: pendingTarget.period,
          activePeriodLabel: periodDef.label,
          gainUnitLabel: periodDef.gainUnitLabel,
          archivePeriodNote: describeArchivePeriodNote(pendingTarget.period),
          activeLanguageScope: pendingTarget.languageScope,
          activeLanguageLabel: formatScopeHeadingLabel(
            pendingTarget.languageScope,
          ),
          selectedDate: "",
          languageScrollIntoView: scrollIntoView,
        });
        this.ensureReaderStoresSynced();
        return;
      }

      if (scrollIntoView !== this.data.languageScrollIntoView) {
        this.setData({ languageScrollIntoView: scrollIntoView });
      }
    }

    if (this.allEntries.length > 0 && this.data.status === "ready") {
      this.applyFilter();
    }
    this.ensureReaderStoresSynced();
  },

  onHide() {
    this.clearSweepTimer();
    this.clearUndoState();
    if (this.data.isSweeping || this.data.archiveSheetVisible) {
      this.setData({
        isSweeping: false,
        archiveSheetVisible: false,
      });
    }
  },

  onUnload() {
    this.clearSweepTimer();
    this.clearUndoState();
  },

  onPullDownRefresh() {
    void this.loadBoard(true);
    if (this.data.selectedDate || this.data.archiveSheetVisible) {
      void this.loadAvailableArchiveDates(true);
    }
    this.ensureReaderStoresSynced();
  },

  clearSweepTimer() {
    if (this.sweepTimer !== null) {
      clearTimeout(this.sweepTimer);
      this.sweepTimer = null;
    }
  },

  clearUndoState() {
    if (this.undoTimer !== null) {
      clearTimeout(this.undoTimer);
      this.undoTimer = null;
    }
    if (this.data.undoVisible || this.data.undoSlug) {
      this.setData({
        undoVisible: false,
        undoSlug: "",
        undoMessage: "",
      });
    }
  },

  showReadHideUndo(slug) {
    if (this.undoTimer !== null) {
      clearTimeout(this.undoTimer);
      this.undoTimer = null;
    }
    this.setData({
      undoVisible: true,
      undoSlug: slug,
      undoMessage: "已隐藏该仓库",
    });
    this.undoTimer = setTimeout(() => {
      this.undoTimer = null;
      this.setData({
        undoVisible: false,
        undoSlug: "",
        undoMessage: "",
      });
    }, READ_HIDE_UNDO_MS);
  },

  resolveReadReferenceTime() {
    const parsedCaptureMs = this.loadedCapturedAt
      ? Date.parse(this.loadedCapturedAt)
      : Number.NaN;
    return this.data.selectedDate && !Number.isNaN(parsedCaptureMs)
      ? new Date(parsedCaptureMs)
      : new Date();
  },

  triggerRadarSweep() {
    this.clearSweepTimer();
    this.setData({ isSweeping: false }, () => {
      this.setData({ isSweeping: true });
      this.sweepTimer = setTimeout(() => {
        this.sweepTimer = null;
        this.setData({ isSweeping: false });
      }, RADAR_SWEEP_RESET_MS);
    });
  },

  ensureReaderStoresSynced() {
    if (!isPreferencesHydrated()) {
      this.ensurePreferencesSynced();
    }
    if (!isBookmarksHydrated()) {
      this.ensureBookmarksSynced();
    }
    if (!isReadMarkersHydrated()) {
      this.ensureReadMarkersSynced();
    }
  },

  resetBoardContextForSwitch(patch) {
    this.clearUndoState();
    this.archiveDatesRequestSequence++;
    this.setData({
      ...patch,
      archiveSheetVisible: false,
      archiveDatesStatus: "idle",
      availableArchiveDates: [],
      archiveScrollHeightRpx: 0,
      previousArchiveDate: "",
      nextArchiveDate: "",
    });
    void this.loadBoard(false);
    if (this.data.selectedDate) {
      void this.loadAvailableArchiveDates(false);
    }
  },

  async loadAvailableArchiveDates(forceRefresh = false) {
    const today = toUtc8DateKey(new Date());
    const board = {
      period: this.data.activePeriod,
      languageScope: this.data.activeLanguageScope,
    };
    const cacheKey = `${makeBoardKey(board)}@${today}`;

    if (!forceRefresh && this.archiveDatesCache.has(cacheKey)) {
      const cached = this.archiveDatesCache.get(cacheKey) ?? [];
      const adjacent = resolveAdjacentArchiveDates(
        cached,
        this.data.selectedDate,
      );
      this.setData({
        todayDateKey: today,
        archiveDatesStatus: "ready",
        availableArchiveDates: cached,
        archiveScrollHeightRpx: computeArchiveScrollHeightRpx(cached.length),
        previousArchiveDate: adjacent.previousDate ?? "",
        nextArchiveDate: adjacent.nextDate ?? "",
      });
      return;
    }

    const requestId = ++this.archiveDatesRequestSequence;
    this.setData({
      todayDateKey: today,
      archiveDatesStatus: "loading",
    });

    let fetchPromise = !forceRefresh
      ? this.inFlightArchiveDatesByKey.get(cacheKey)
      : undefined;
    if (!fetchPromise) {
      fetchPromise = fetchAvailableArchiveDates(
        board,
        today,
        ARCHIVE_DATES_LIMIT,
      ).finally(() => {
        if (this.inFlightArchiveDatesByKey.get(cacheKey) === fetchPromise) {
          this.inFlightArchiveDatesByKey.delete(cacheKey);
        }
      });
      this.inFlightArchiveDatesByKey.set(cacheKey, fetchPromise);
    }

    try {
      const dates = await fetchPromise;
      if (requestId !== this.archiveDatesRequestSequence) {
        return;
      }
      this.archiveDatesCache.set(cacheKey, dates);
      const adjacent = resolveAdjacentArchiveDates(
        dates,
        this.data.selectedDate,
      );
      this.setData({
        todayDateKey: today,
        archiveDatesStatus: "ready",
        availableArchiveDates: dates,
        archiveScrollHeightRpx: computeArchiveScrollHeightRpx(dates.length),
        previousArchiveDate: adjacent.previousDate ?? "",
        nextArchiveDate: adjacent.nextDate ?? "",
      });
    } catch (error) {
      if (requestId !== this.archiveDatesRequestSequence) {
        return;
      }
      console.error("Failed to fetch available archive dates:", board, error);
      this.setData({
        archiveDatesStatus: "error",
      });
    }
  },

  switchLanguageScope(scope, scrollIntoView) {
    if (scope === this.data.activeLanguageScope) {
      return;
    }

    this.resetBoardContextForSwitch({
      activeLanguageScope: scope,
      activeLanguageLabel: formatScopeHeadingLabel(scope),
      ...(scrollIntoView
        ? { languageScrollIntoView: `lang-${scope}` }
        : this.data.languageScrollIntoView
          ? { languageScrollIntoView: "" }
          : {}),
    });
  },

  onSelectPeriod(event) {
    const period = event.currentTarget.dataset.period;
    if (!period || period === this.data.activePeriod) {
      return;
    }

    const definition = getPeriodDefinition(period);
    this.resetBoardContextForSwitch({
      activePeriod: period,
      activePeriodLabel: definition.label,
      gainUnitLabel: definition.gainUnitLabel,
      archivePeriodNote: describeArchivePeriodNote(period),
    });
  },

  onSelectLanguageScope(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!isLanguageScope(scope)) {
      return;
    }
    this.switchLanguageScope(scope, false);
  },

  onOpenLanguageSettings() {
    requestMePinnedLanguageScopesFocus();
    wx.switchTab({
      url: "/pages/me/index",
      fail: () => {
        clearMePinnedLanguageScopesFocus();
      },
    });
  },

  onTapScanTime() {
    wx.showToast({
      title: "每日 08:00 与 20:00（UTC+8）自动更新",
      icon: "none",
      duration: 2600,
    });
  },

  onTogglePulseExpanded() {
    if (!this.data.observatoryPulse?.hasExpandableDetails) {
      return;
    }
    this.setData({ pulseExpanded: !this.data.pulseExpanded });
  },

  onTapPulseLanguage(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!isLanguageScope(scope) || scope === "all") {
      return;
    }
    this.switchLanguageScope(scope, true);
  },

  onSelectSortMode(event) {
    const mode = event.currentTarget.dataset.mode;
    if (!isBoardSortMode(mode)) {
      return;
    }

    if (mode === this.data.activeSortMode) {
      if (this.data.showSortExplainer) {
        this.setData({ showSortExplainer: false });
      }
      return;
    }

    this.setData({
      activeSortMode: mode,
      activeSortLabel: getBoardSortModeDefinition(mode).label,
      ...(this.data.showSortExplainer ? { showSortExplainer: false } : {}),
    });
    if (this.allEntries.length > 0 && this.data.status === "ready") {
      this.applyFilter();
    }
  },

  onToggleSortExplainer() {
    this.setData({ showSortExplainer: !this.data.showSortExplainer });
  },

  onCloseSortExplainer() {
    if (!this.data.showSortExplainer) {
      return;
    }
    this.setData({ showSortExplainer: false });
  },

  onResetFilters() {
    if (!this.data.newOnly && !this.data.hideRead) {
      return;
    }
    this.clearUndoState();
    this.setData({ newOnly: false, hideRead: false });
    this.applyFilter();
  },

  onToggleNewOnly() {
    this.setData({ newOnly: !this.data.newOnly });
    this.applyFilter();
  },

  onToggleHideRead() {
    const nextHideRead = !this.data.hideRead;
    if (!nextHideRead) {
      this.clearUndoState();
    }
    this.setData({ hideRead: nextHideRead });
    this.applyFilter();
  },

  applyDateSelection(nextSelectedDate) {
    const today = toUtc8DateKey(new Date());
    const normalized: DateKey | "" =
      nextSelectedDate && nextSelectedDate < today ? nextSelectedDate : "";
    this.clearUndoState();
    const adjacent = resolveAdjacentArchiveDates(
      this.data.availableArchiveDates,
      normalized,
    );
    this.setData({
      todayDateKey: today,
      selectedDate: normalized,
      archiveSheetVisible: false,
      previousArchiveDate: adjacent.previousDate ?? "",
      nextArchiveDate: adjacent.nextDate ?? "",
    });
    void this.loadBoard(false);
    if (normalized && this.data.archiveDatesStatus !== "ready") {
      void this.loadAvailableArchiveDates(false);
    }
  },

  onOpenArchiveSheet() {
    this.setData({ archiveSheetVisible: true });
    void this.loadAvailableArchiveDates(false);
  },

  onCloseArchiveSheet() {
    if (!this.data.archiveSheetVisible) {
      return;
    }
    this.setData({ archiveSheetVisible: false });
  },

  onRetryArchiveDates() {
    void this.loadAvailableArchiveDates(true);
  },

  onPickArchiveDate(event) {
    const date = event.currentTarget.dataset.date;
    if (!date) {
      return;
    }
    if (date === this.data.selectedDate) {
      this.onCloseArchiveSheet();
      return;
    }
    this.applyDateSelection(date);
  },

  onStepPreviousArchive() {
    if (!this.data.previousArchiveDate) {
      return;
    }
    this.applyDateSelection(this.data.previousArchiveDate);
  },

  onStepNextArchive() {
    if (!this.data.nextArchiveDate) {
      return;
    }
    this.applyDateSelection(this.data.nextArchiveDate);
  },

  onReturnToToday() {
    if (!this.data.selectedDate) {
      this.onCloseArchiveSheet();
      return;
    }
    this.applyDateSelection("");
  },

  onOpenSearch() {
    wx.navigateTo({
      url: "/pages/search/index",
    });
  },

  onTapRankEntry(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    wx.navigateTo({
      url: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}&period=${this.data.activePeriod}`,
    });
  },

  async onToggleBookmark(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug || this.inFlightBookmarkSlugs.has(slug)) {
      return;
    }

    const entry = this.allEntries.find((item) => item.slug === slug);
    if (!entry) {
      return;
    }

    this.inFlightBookmarkSlugs.add(slug);
    let wasBookmarked = false;
    try {
      if (!isBookmarksHydrated()) {
        try {
          await ensureBookmarksHydrated();
        } catch (hydrationError) {
          console.error(
            "Failed to hydrate bookmarks before toggling:",
            slug,
            hydrationError,
          );
          wx.showToast({
            title: "收藏状态同步中，请稍后重试",
            icon: "none",
          });
          return;
        }
      }

      wasBookmarked = isSlugBookmarkedInCache(slug);
      const syncPromise = wasBookmarked
        ? removeBookmark(slug)
        : addBookmarkFromRankEntry(entry);
      this.applyFilter();

      await syncPromise;
      this.applyFilter();
    } catch (error) {
      console.error("Failed to toggle bookmark on board:", slug, error);
      this.applyFilter();
      wx.showToast({
        title: wasBookmarked ? "取消收藏失败，请重试" : "收藏失败，请重试",
        icon: "none",
      });
    } finally {
      this.inFlightBookmarkSlugs.delete(slug);
    }
  },

  async onToggleReadMarker(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }

    const displayEntry = this.data.entries.find((item) => item.slug === slug);
    const rawEntry = this.allEntries.find((item) => item.slug === slug);
    if (!displayEntry || !rawEntry) {
      return;
    }

    const wasRead = displayEntry.isRead;
    const actionSeq = ++this.readMarkerActionSequence;
    this.readMarkerActionSeqBySlug.set(slug, actionSeq);

    const syncPromise = wasRead
      ? unmarkRepositoryAsRead(slug)
      : markRepositoryAsRead(slug, {
          primaryLanguage: rawEntry.primaryLanguage,
          summary: rawEntry.briefOneLine ?? null,
        });

    this.applyFilter();

    if (!wasRead && this.data.hideRead) {
      this.showReadHideUndo(slug);
    } else if (this.data.undoSlug === slug) {
      this.clearUndoState();
    }

    try {
      await syncPromise;
      if (this.readMarkerActionSeqBySlug.get(slug) === actionSeq) {
        this.applyFilter();
      }
    } catch (error) {
      console.error("Failed to toggle read marker:", slug, error);
      if (this.readMarkerActionSeqBySlug.get(slug) === actionSeq) {
        if (this.data.undoSlug === slug) {
          this.clearUndoState();
        }
        this.applyFilter();
        wx.showToast({
          title: wasRead ? "恢复未读失败，请重试" : "已读状态同步失败，请重试",
          icon: "none",
        });
      }
    }
  },

  async onUndoHideRead() {
    const slug = this.data.undoSlug;
    this.clearUndoState();
    if (!slug) {
      return;
    }

    const actionSeq = ++this.readMarkerActionSequence;
    this.readMarkerActionSeqBySlug.set(slug, actionSeq);
    const syncPromise = unmarkRepositoryAsRead(slug);
    this.applyFilter();

    try {
      await syncPromise;
      if (this.readMarkerActionSeqBySlug.get(slug) === actionSeq) {
        this.applyFilter();
      }
    } catch (error) {
      console.error("Failed to undo read-hide:", slug, error);
      if (this.readMarkerActionSeqBySlug.get(slug) === actionSeq) {
        this.applyFilter();
        wx.showToast({
          title: "撤销失败，请重试",
          icon: "none",
        });
      }
    }
  },

  buildBoardSharePayload() {
    const query = serializeBoardShareQuery({
      period: this.data.activePeriod,
      languageScope: this.data.activeLanguageScope,
      sortMode: this.data.activeSortMode,
      selectedDate: this.data.selectedDate,
    });
    const titleParts = [
      "星标雷达",
      this.data.selectedDate
        ? `${this.data.selectedDate} ${this.data.activePeriodLabel}`
        : this.data.activePeriodLabel,
      this.data.activeLanguageLabel,
    ];
    if (this.data.activeSortMode !== "official") {
      titleParts.push(this.data.activeSortLabel);
    }
    return {
      title: titleParts.join(" · "),
      query,
    };
  },

  onShareAppMessage() {
    const { title, query } = this.buildBoardSharePayload();
    return {
      title,
      path: `/pages/board/index?${query}`,
    };
  },

  onShareTimeline() {
    return this.buildBoardSharePayload();
  },

  onRetry() {
    void this.loadBoard(false);
    if (this.data.selectedDate) {
      void this.loadAvailableArchiveDates(false);
    }
    this.ensureReaderStoresSynced();
  },

  syncLanguageOptions() {
    const ordered = orderLanguageScopes(getCachedPinnedLanguageScopes());
    const current = this.data.languageOptions;
    const isSameOrder =
      current.length === ordered.length &&
      current.every(
        (definition, index) => definition.scope === ordered[index]?.scope,
      );
    if (!isSameOrder) {
      this.setData({ languageOptions: toDisplayLanguageOptions(ordered) });
    }
  },

  ensurePreferencesSynced() {
    void ensurePreferencesHydrated()
      .then(() => {
        this.syncLanguageOptions();
      })
      .catch(() => undefined);
  },

  ensureBookmarksSynced() {
    void ensureBookmarksHydrated()
      .then(() => {
        if (this.allEntries.length > 0 && this.data.status === "ready") {
          this.applyFilter();
        }
      })
      .catch(() => undefined);
  },

  ensureReadMarkersSynced() {
    void ensureReadMarkersHydrated()
      .then(() => {
        if (this.allEntries.length > 0 && this.data.status === "ready") {
          this.applyFilter();
        }
      })
      .catch(() => undefined);
  },

  buildFilteredView(options?: {
    readonly isColdStart?: boolean;
    readonly newOnly?: boolean;
    readonly hideRead?: boolean;
  }) {
    const isColdStart = options?.isColdStart ?? this.data.isColdStart;
    const activeNewOnly = options?.newOnly ?? this.data.newOnly;
    const activeHideRead = options?.hideRead ?? this.data.hideRead;
    const parsedCaptureMs = this.loadedCapturedAt
      ? Date.parse(this.loadedCapturedAt)
      : Number.NaN;
    const referenceTime = this.resolveReadReferenceTime();

    const totalEntryCount = this.allEntries.length;
    const newEntryCount = isColdStart
      ? 0
      : this.allEntries.filter((entry) => entry.isNewEntry).length;

    const sortMode = this.data.activeSortMode;
    const projected = projectBoardRankEntries(this.allEntries, {
      newOnly: activeNewOnly,
      hideRead: activeHideRead,
      sortMode,
      readMarkersByDocId: getCachedReadMarkers(),
      referenceTime,
    });

    const snapshotReferenceTime = !Number.isNaN(parsedCaptureMs)
      ? new Date(parsedCaptureMs)
      : referenceTime;

    const entries = toDisplayEntries(projected, {
      sortMode,
      isColdStart,
      snapshotReferenceTime,
    });

    return {
      totalEntryCount,
      newEntryCount,
      entries,
      filteredEmptyMessage: describeFilteredEmpty(
        activeNewOnly,
        activeHideRead,
        isColdStart,
      ),
    };
  },

  applyFilter() {
    this.setData(this.buildFilteredView());
  },

  async loadBoard(isRefresh = false) {
    const requestId = ++this.requestSequence;
    const wasReadyBeforeRefresh = isRefresh && this.data.status === "ready";
    const previousCapturedAt = wasReadyBeforeRefresh
      ? this.loadedCapturedAt
      : "";
    const today = toUtc8DateKey(new Date());
    const board = {
      period: this.data.activePeriod,
      languageScope: this.data.activeLanguageScope,
    };
    const historicalDate = this.data.selectedDate;

    if (!isRefresh) {
      this.allEntries = [];
      this.loadedCapturedAt = "";
      this.setData({
        status: "loading",
        todayDateKey: today,
        observatoryPulse: null,
        totalEntryCount: 0,
        newEntryCount: 0,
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
        this.loadedCapturedAt = boardCapture?.capturedAt ?? "";
        this.setData({
          status: "empty",
          todayDateKey: today,
          isColdStart: false,
          observatoryPulse: null,
          totalEntryCount: 0,
          newEntryCount: 0,
          entries: [],
          updatedLabel: boardCapture
            ? formatUtc8DateTime(boardCapture.capturedAt)
            : "",
          emptyMessage: historicalDate
            ? `${historicalDate} 暂无该榜单的历史归档`
            : "该榜单暂无数据，等待同步",
        });
        return;
      }

      const isUnchangedLiveSnapshot =
        wasReadyBeforeRefresh &&
        !historicalDate &&
        Boolean(previousCapturedAt) &&
        boardCapture.capturedAt === previousCapturedAt;
      const isColdStart = Boolean(boardCapture.isColdStart);
      const shouldSweep = isRefresh || !this.hasPlayedInitialSweep;
      this.hasPlayedInitialSweep = true;
      this.allEntries = [...boardCapture.entries];
      this.loadedCapturedAt = boardCapture.capturedAt;
      const observatoryPulse = buildDisplayObservatoryPulse(
        this.allEntries,
        board.languageScope,
        isColdStart,
      );
      const filteredView = this.buildFilteredView({ isColdStart });
      this.setData(
        {
          status: "ready",
          todayDateKey: today,
          isColdStart,
          observatoryPulse,
          ...filteredView,
          updatedLabel: formatUtc8DateTime(boardCapture.capturedAt),
        },
        () => {
          if (shouldSweep) {
            this.triggerRadarSweep();
          }
          if (isUnchangedLiveSnapshot) {
            wx.showToast({
              title: "当前已是最新批次（每日 08:00 / 20:00 更新）",
              icon: "none",
              duration: 2400,
            });
          }
        },
      );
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
      this.loadedCapturedAt = "";
      this.setData({
        status: "error",
        todayDateKey: today,
        observatoryPulse: null,
        totalEntryCount: 0,
        newEntryCount: 0,
        entries: [],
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
